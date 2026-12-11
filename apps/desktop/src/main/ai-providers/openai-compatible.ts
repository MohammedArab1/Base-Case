import type { AiModelSummary, AiTestConnectionResult } from '../../shared/types'
import { getLogger } from '../logger'
import { applyOpenCodeHeaders } from './opencode'
import { abortError, AiProviderError } from './types'
import type { AiProvider, AiProviderRequest } from './types'

const defaultTimeoutMs = 120_000
const testTimeoutMs = 15_000

type JsonMode = 'schema' | 'object' | 'none'

function sanitizeProviderDetail(detail: string): string {
  return truncate(
    detail
      .replace(/\b(?:sk|rk|pk)-[A-Za-z0-9_-]{8,}\b/g, '[redacted-key]')
      .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [redacted]')
      .replace(/("?(?:x-opencode-session|session)"?\s*[:=]\s*)["']?[^"',}\s]+/gi, '$1[redacted]')
      .replace(/\s+/g, ' ')
      .trim(),
    800,
  )
}

function describeStatus(status: number, detail: string): string {
  const providerDetail = sanitizeProviderDetail(detail)

  if (status === 401 || status === 403) {
    return `The provider rejected the API key or request (${status}).${
      providerDetail ? ` Provider response: ${providerDetail}.` : ''
    } Check the key, custom headers, and endpoint in Settings.`
  }
  if (status === 404) {
    return 'The provider endpoint was not found (404). Check the base URL and model name.'
  }
  if (status === 429) {
    return 'The provider is rate-limiting requests (429). Wait a moment and try again.'
  }
  if (status >= 500) {
    return `The provider returned a server error (${status}). Try again later.`
  }
  return `The provider returned ${status}: ${truncate(providerDetail || detail, 500)}`
}

function describeModelsStatus(status: number, detail: string): string {
  if (status === 404) {
    return 'The provider does not expose GET /models (404). Enter the model name manually, or check the base URL.'
  }

  return describeStatus(status, detail)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Accepts the standard OpenAI list envelope (`{ data: [...] }`), a few common
 * variants, and a bare array so local gateways work without changes.
 */
function modelList(payload: unknown): AiModelSummary[] {
  const entries = Array.isArray(payload)
    ? payload
    : isRecord(payload) && Array.isArray(payload.data)
      ? payload.data
      : isRecord(payload) && Array.isArray(payload.models)
        ? payload.models
        : []
  const seen = new Set<string>()
  const models: AiModelSummary[] = []

  for (const entry of entries) {
    const id =
      typeof entry === 'string'
        ? entry.trim()
        : isRecord(entry) && typeof entry.id === 'string'
          ? entry.id.trim()
          : ''
    const ownedBy =
      isRecord(entry) && typeof entry.owned_by === 'string'
        ? entry.owned_by.trim()
        : isRecord(entry) && typeof entry.ownedBy === 'string'
          ? entry.ownedBy.trim()
          : ''

    if (!id || seen.has(id)) {
      continue
    }

    seen.add(id)
    models.push(ownedBy ? { id, ownedBy } : { id })
  }

  return models.sort((left, right) => left.id.localeCompare(right.id))
}

export interface OpenAiCompatibleOptions {
  readonly baseUrl: string
  readonly model: string
  readonly apiKey: string
  readonly contextWindow: number
  readonly headers?: Readonly<Record<string, string>>
  /** Stable per-conversation id used by OpenCode endpoints. */
  readonly sessionId?: string
  readonly userAgent?: string
  readonly timeoutMs?: number
}

interface ChatCompletionPayload {
  readonly choices?: readonly {
    readonly delta?: { readonly content?: unknown }
    readonly message?: { readonly content?: unknown }
    readonly text?: string
    readonly finish_reason?: string | null
  }[]
}

interface StreamSummary {
  characters: number
  events: number
  chunks: number
  finishReason: string | null
}

function contentText(content: unknown): string {
  if (typeof content === 'string') {
    return content
  }

  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === 'string') {
          return part
        }

        if (part && typeof part === 'object' && 'text' in part) {
          const text = (part as { text?: unknown }).text
          return typeof text === 'string' ? text : ''
        }

        return ''
      })
      .join('')
  }

  return ''
}

function choiceText(payload: ChatCompletionPayload): string {
  const choice = payload.choices?.[0]
  return (
    contentText(choice?.delta?.content) ||
    contentText(choice?.message?.content) ||
    choice?.text ||
    ''
  )
}

function choiceFinishReason(payload: ChatCompletionPayload): string | null {
  const reason = payload.choices?.[0]?.finish_reason
  return typeof reason === 'string' && reason.length > 0 ? reason : null
}

function truncate(value: string, limit: number): string {
  return value.length <= limit ? value : `${value.slice(0, limit)}… [truncated]`
}

/**
 * Adapter for the OpenAI chat-completions shape, which covers OpenAI,
 * OpenRouter, Groq, Together, Ollama, LM Studio, and vLLM.
 */
export class OpenAiCompatibleProvider implements AiProvider {
  readonly id = 'openai-compatible'
  readonly name = 'OpenAI-compatible provider'
  readonly type = 'openai-compatible' as const

  private readonly controllers = new Map<string, AbortController>()

  constructor(private readonly options: OpenAiCompatibleOptions) {}

  get contextWindow(): number {
    return this.options.contextWindow
  }

  available(): boolean {
    return this.options.baseUrl.trim().length > 0 && this.options.model.trim().length > 0
  }

  async stream(request: AiProviderRequest, onChunk: (text: string) => void): Promise<void> {
    const controller = new AbortController()
    this.controllers.set(request.requestId, controller)

    const timeout = setTimeout(() => {
      controller.abort(abortError('timeout', 'The provider did not respond in time.'))
    }, this.options.timeoutMs ?? defaultTimeoutMs)

    const onExternalAbort = (): void => controller.abort()
    request.signal?.addEventListener('abort', onExternalAbort, { once: true })

    try {
      const response = await this.sendWithFormatFallback(request, controller.signal)
      const first = await this.consumeResponse(response, onChunk)
      let finishReason = first.finishReason

      if (first.characters === 0) {
        // Some gateways return an empty SSE stream even though they can answer
        // the same request in non-streaming mode.
        getLogger('ai.provider').warn('provider.empty_stream_retry', {
          model: this.options.model,
        })
        const fallback = await this.sendWithFormatFallback(request, controller.signal, false)
        const second = await this.consumeResponse(fallback, onChunk)
        finishReason = second.finishReason

        if (second.characters === 0) {
          throw new AiProviderError(
            'provider',
            'The provider returned an empty response. Check that the selected model supports chat completions and try a different model.',
          )
        }
      }

      if (finishReason === 'length') {
        getLogger('ai.provider').warn('provider.output_truncated', {
          model: this.options.model,
        })
      }
    } catch (error) {
      if (controller.signal.aborted) {
        const reason = controller.signal.reason
        throw reason instanceof AiProviderError
          ? reason
          : abortError('cancelled', 'The AI request was cancelled.')
      }

      throw error instanceof AiProviderError
        ? error
        : new AiProviderError(
            'provider',
            error instanceof Error ? error.message : 'The AI request failed.',
          )
    } finally {
      clearTimeout(timeout)
      request.signal?.removeEventListener('abort', onExternalAbort)
      this.controllers.delete(request.requestId)
    }
  }

  cancel(requestId: string): void {
    this.controllers.get(requestId)?.abort()
  }

  async testConnection(): Promise<AiTestConnectionResult> {
    const started = Date.now()
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), testTimeoutMs)
    const log = getLogger('ai.provider')

    try {
      const response = await fetch(this.endpoint(), {
        method: 'POST',
        headers: this.headers('application/json'),
        body: JSON.stringify({
          model: this.options.model,
          messages: [{ role: 'user', content: 'Reply with the single word: ready' }],
          max_tokens: 5,
          temperature: 0,
          stream: false,
        }),
        signal: controller.signal,
      })
      const latencyMs = Date.now() - started

      if (!response.ok) {
        const detail = await response.text()
        log.warn('provider.test_failed', {
          status: response.status,
          model: this.options.model,
          detail: sanitizeProviderDetail(detail),
        })
        return {
          ok: false,
          message: describeStatus(response.status, detail),
          latencyMs,
          model: this.options.model,
        }
      }

      await response.text()
      log.info('provider.test_ok', { latencyMs, model: this.options.model })
      return {
        ok: true,
        message: `Connected in ${latencyMs} ms.`,
        latencyMs,
        model: this.options.model,
      }
    } catch (error) {
      return {
        ok: false,
        message: controller.signal.aborted
          ? 'The provider did not respond within 15 seconds.'
          : error instanceof Error
            ? error.message
            : 'The connection test failed.',
        latencyMs: Date.now() - started,
        model: this.options.model,
      }
    } finally {
      clearTimeout(timeout)
    }
  }

  async listModels(): Promise<AiModelSummary[]> {
    const started = Date.now()
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), testTimeoutMs)
    const log = getLogger('ai.provider')

    try {
      const response = await fetch(this.modelsEndpoint(), {
        method: 'GET',
        headers: this.headers('application/json'),
        signal: controller.signal,
      })
      const latencyMs = Date.now() - started

      if (!response.ok) {
        const detail = await response.text()
        log.warn('provider.models_failed', {
          status: response.status,
          detail: sanitizeProviderDetail(detail),
        })
        throw new AiProviderError('provider', describeModelsStatus(response.status, detail))
      }

      const models = modelList((await response.json()) as unknown)
      log.info('provider.models_listed', { latencyMs, count: models.length })
      return models
    } catch (error) {
      if (error instanceof AiProviderError) {
        throw error
      }

      throw new AiProviderError(
        'provider',
        controller.signal.aborted
          ? 'The provider did not respond within 15 seconds.'
          : error instanceof Error
            ? error.message
            : 'The model list could not be loaded.',
      )
    } finally {
      clearTimeout(timeout)
    }
  }

  private endpoint(): string {
    const base = this.options.baseUrl.trim().replace(/\/$/, '')
    return base.endsWith('/chat/completions') ? base : `${base}/chat/completions`
  }

  private modelsEndpoint(): string {
    const base = this.options.baseUrl.trim().replace(/\/+$/, '')
    const root = base.endsWith('/chat/completions')
      ? base.slice(0, -'/chat/completions'.length)
      : base
    return root.endsWith('/models') ? root : `${root}/models`
  }

  private headers(accept = 'text/event-stream'): Record<string, string> {
    return applyOpenCodeHeaders(
      {
        'Content-Type': 'application/json',
        Accept: accept,
        ...(this.options.apiKey ? { Authorization: `Bearer ${this.options.apiKey}` } : {}),
        ...this.options.headers,
      },
      this.options.baseUrl,
      this.options.sessionId ?? 'ses_basecase',
      this.options.userAgent ?? 'BaseCase',
    )
  }

  private async sendWithFormatFallback(
    request: AiProviderRequest,
    signal: AbortSignal,
    stream = true,
  ): Promise<Response> {
    const modes: readonly JsonMode[] = request.jsonSchema ? ['schema', 'object', 'none'] : ['none']
    const log = getLogger('ai.provider')
    let lastStatus = 0
    let lastDetail = ''

    for (const mode of modes) {
      const response = await this.post(request, signal, mode, stream)

      if (response.ok) {
        return response
      }

      lastStatus = response.status
      lastDetail = await response.text()
      log.warn('provider.http_error', {
        status: lastStatus,
        model: this.options.model,
        format: mode,
        detail: sanitizeProviderDetail(lastDetail),
      })

      // Not every OpenAI-compatible endpoint implements `response_format`.
      // Fall back from a strict schema to JSON mode to no format at all.
      const formatRejected = lastStatus === 400 || lastStatus === 415 || lastStatus === 422

      if (!formatRejected || !request.jsonSchema) {
        throw new AiProviderError('provider', describeStatus(lastStatus, lastDetail))
      }
    }

    throw new AiProviderError('provider', describeStatus(lastStatus, lastDetail))
  }

  private post(
    request: AiProviderRequest,
    signal: AbortSignal,
    jsonMode: JsonMode,
    stream: boolean,
  ): Promise<Response> {
    const body: Record<string, unknown> = {
      model: this.options.model,
      messages: [{ role: 'system', content: request.system }, ...request.messages],
      stream,
      temperature: request.temperature,
      max_tokens: request.maxOutputTokens,
    }

    if (request.jsonSchema && jsonMode === 'schema') {
      body.response_format = {
        type: 'json_schema',
        json_schema: {
          name: `base_case_${request.feature}`,
          schema: request.jsonSchema,
          strict: false,
        },
      }
    } else if (request.jsonSchema && jsonMode === 'object') {
      body.response_format = { type: 'json_object' }
    }

    return fetch(this.endpoint(), {
      method: 'POST',
      headers: this.headers(stream ? 'text/event-stream' : 'application/json'),
      body: JSON.stringify(body),
      signal,
    })
  }

  private async consumeResponse(
    response: Response,
    onChunk: (text: string) => void,
  ): Promise<StreamSummary> {
    const contentType = response.headers.get('content-type') ?? ''

    if (contentType.includes('application/json')) {
      const payload = (await response.json()) as ChatCompletionPayload
      const text = choiceText(payload)

      getLogger('ai.provider').info('provider.json_response', {
        model: this.options.model,
        characters: text.length,
      })

      if (text) {
        onChunk(text)
      }

      return {
        characters: text.length,
        events: 1,
        chunks: text ? 1 : 0,
        finishReason: choiceFinishReason(payload),
      }
    }

    if (!response.body) {
      throw new AiProviderError('provider', 'The provider returned an empty response.')
    }

    return this.readStream(response.body, onChunk)
  }

  private async readStream(
    body: ReadableStream<Uint8Array>,
    onChunk: (text: string) => void,
  ): Promise<StreamSummary> {
    const reader = body.getReader()
    const decoder = new TextDecoder()
    const log = getLogger('ai.provider')
    let buffer = ''
    let raw = ''
    let events = 0
    let chunks = 0
    let characters = 0
    let finishReason: string | null = null
    let done = false

    const summary = (): StreamSummary => ({
      characters,
      events,
      chunks,
      finishReason,
    })

    const emitPayload = (payload: ChatCompletionPayload): void => {
      events += 1
      finishReason = choiceFinishReason(payload) ?? finishReason
      const text = choiceText(payload)

      if (text) {
        chunks += 1
        characters += text.length
        onChunk(text)
      }
    }

    const handleData = (data: string): boolean => {
      if (!data) {
        return false
      }

      if (data === '[DONE]') {
        done = true
        return true
      }

      try {
        emitPayload(JSON.parse(data) as ChatCompletionPayload)
      } catch {
        // Ignore keep-alive or provider-specific non-JSON events.
      }

      return false
    }

    const processLine = (line: string): boolean => {
      const trimmed = line.trim()

      if (!trimmed || trimmed.startsWith(':')) {
        return false
      }

      const data = trimmed.startsWith('data:')
        ? trimmed.slice(5).trim()
        : trimmed.startsWith('{') || trimmed.startsWith('[')
          ? trimmed
          : ''

      return handleData(data)
    }

    try {
      while (!done) {
        const { done: streamDone, value } = await reader.read()

        if (streamDone) {
          break
        }

        const chunk = decoder.decode(value, { stream: true })
        raw += chunk
        buffer += chunk.replaceAll('\r\n', '\n')

        let newline = buffer.indexOf('\n')
        while (newline !== -1) {
          const line = buffer.slice(0, newline)
          buffer = buffer.slice(newline + 1)

          if (processLine(line)) {
            break
          }

          newline = buffer.indexOf('\n')
        }
      }

      if (!done) {
        raw += decoder.decode()

        // SSE may omit the final newline; NDJSON may be a single line.
        if (buffer.trim()) {
          processLine(buffer)
        }
      }

      if (!done && characters === 0 && raw.trim()) {
        // A provider may return one pretty-printed JSON object with a missing
        // or non-standard content type. Try the whole body as a fallback.
        try {
          emitPayload(JSON.parse(raw) as ChatCompletionPayload)
        } catch {
          // The body was not a single JSON object; the stream had no content.
        }
      }

      if (done) {
        await reader.cancel().catch(() => undefined)
      }

      return summary()
    } finally {
      log.info('provider.stream_complete', {
        model: this.options.model,
        events,
        chunks,
        characters,
        finishReason,
      })

      if (characters === 0) {
        log.warn('provider.empty_stream', { model: this.options.model, events })
      }
    }
  }
}
