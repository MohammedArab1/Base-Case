import { app, safeStorage } from 'electron'
import type {
  AiEvent,
  AiFeature,
  AiFeedbackInput,
  AiModelsInput,
  AiModelSummary,
  AiPreview,
  AiProviderStatus,
  AiProviderType,
  AiRequest,
  AiRunOutcome,
  AiStructuredResult,
  AiTestConnectionResult,
  SaveAiConfigInput,
} from '../shared/types'
import { buildContext } from './ai-context'
import { applyGuardrails } from './ai-guardrails'
import { createProvider } from './ai-providers'
import {
  conversationKeyFor,
  openCodeSessionId,
  stripOpenCodeSessionHeader,
} from './ai-providers/opencode'
import { AiProviderError } from './ai-providers/types'
import type { AiProvider } from './ai-providers/types'
import { RateLimiter } from './ai-rate-limit'
import { aiJsonSchema, parseStructuredOutput } from './ai-schemas'
import type { ContentRepository } from './content'
import { getLogger } from './logger'
import type { AiFeedbackRepository } from './repositories/ai-feedback'
import type { AiProviderRepository } from './repositories/ai-providers'
import type { SettingsRepository } from './repositories/settings'
import type { SettingsStore } from './settings'

const KEY_SETTING = 'ai.apiKey'
const CONTEXT_WINDOW_SETTING = 'ai.contextWindow'
const DEFAULT_CONTEXT_WINDOW = 32768
const MOCK_CONTEXT_WINDOW = 8192
const MAX_CONTEXT_WINDOW = 2_000_000
const MIN_CONTEXT_WINDOW = 2048

const featureLabels: Record<AiFeature, string> = {
  explain: 'Explain failure',
  hint: 'Hint',
  approach: 'Approach review',
  complexity: 'Complexity review',
  mistakeTags: 'Mistake tag suggestions',
  explainBack: 'Explain-back check',
  designNotes: 'Design review',
  followUp: 'Follow-up interviewer',
  concept: 'Lesson clarification',
}

const reservedHeaders = new Set([
  'connection',
  'content-length',
  'host',
  'transfer-encoding',
  'upgrade',
])

function parseHeaders(value: string | null | undefined): Record<string, string> {
  if (!value) {
    return {}
  }

  try {
    const parsed = JSON.parse(value) as unknown

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {}
    }

    return Object.fromEntries(
      Object.entries(parsed).filter(
        (entry): entry is [string, string] => typeof entry[1] === 'string',
      ),
    )
  } catch {
    return {}
  }
}

export function sanitizeHeaders(input?: Readonly<Record<string, string>>): Record<string, string> {
  const entries = Object.entries(input ?? {})

  if (entries.length > 50) {
    throw new Error('At most 50 custom headers are allowed.')
  }

  const headers: Record<string, string> = {}

  for (const [rawName, rawValue] of entries) {
    const name = rawName.trim()
    const value = rawValue.trim()

    if (!/^[A-Za-z0-9-]+$/.test(name)) {
      throw new Error(`Invalid header name: ${rawName}`)
    }

    if (reservedHeaders.has(name.toLowerCase())) {
      throw new Error(`The ${name} header is managed by the app.`)
    }

    if (value.length > 4000 || /[\r\n]/.test(value)) {
      throw new Error(`Invalid value for the ${name} header.`)
    }

    headers[name] = value
  }

  return headers
}

function endpointHost(baseUrl: string): string {
  try {
    const url = new URL(baseUrl)
    return `${url.protocol}//${url.host}${url.pathname}`
  } catch {
    return baseUrl ? 'invalid-url' : ''
  }
}

function providerLogFields(status: AiProviderStatus): Record<string, unknown> {
  return {
    provider: status.type,
    model: status.model,
    endpoint: endpointHost(status.baseUrl),
    hasKey: status.hasKey,
    headerNames: Object.keys(status.headers),
  }
}

function isProviderType(value: string): value is AiProviderType {
  return value === 'none' || value === 'mock' || value === 'openai-compatible'
}

function toProviderError(error: unknown): AiProviderError {
  if (error instanceof AiProviderError) {
    return error
  }

  return new AiProviderError(
    'provider',
    error instanceof Error ? error.message : 'The AI request failed.',
  )
}

export class AiService {
  private readonly active = new Map<string, AiProvider>()
  private readonly limiter = new RateLimiter(8, 60_000)
  private readonly userAgent = `BaseCase/${app.getVersion()}`

  constructor(
    private readonly providers: AiProviderRepository,
    private readonly settings: SettingsRepository,
    private readonly appSettings: SettingsStore,
    private readonly content: ContentRepository,
    private readonly feedbackRepository: AiFeedbackRepository,
  ) {}

  getStatus(): AiProviderStatus {
    const stored = this.providers.getConfig()

    if (!stored) {
      return {
        type: 'none',
        baseUrl: '',
        model: '',
        contextWindow: DEFAULT_CONTEXT_WINDOW,
        headers: {},
        enabled: false,
        hasKey: false,
      }
    }

    const type = isProviderType(stored.type) ? stored.type : 'none'

    return {
      type,
      baseUrl: stored.base_url,
      model: stored.model,
      contextWindow: this.getContextWindow(type),
      headers: stripOpenCodeSessionHeader(parseHeaders(stored.headers_json), stored.base_url),
      enabled: stored.enabled === 1,
      hasKey: Boolean(this.settings.get(KEY_SETTING)),
    }
  }

  async saveConfig(input: SaveAiConfigInput): Promise<AiProviderStatus> {
    if (input.clearKey) {
      this.settings.remove(KEY_SETTING)
    } else if (input.apiKey && input.apiKey.trim().length > 0) {
      if (!(await safeStorage.isAsyncEncryptionAvailable())) {
        throw new Error('Encryption is unavailable, so the API key was not saved.')
      }

      const encrypted = await safeStorage.encryptStringAsync(input.apiKey.trim())
      this.settings.set(KEY_SETTING, encrypted.toString('base64'))
    }

    if (input.contextWindow !== undefined) {
      const clamped = Math.min(
        MAX_CONTEXT_WINDOW,
        Math.max(MIN_CONTEXT_WINDOW, Math.round(input.contextWindow)),
      )
      this.settings.set(CONTEXT_WINDOW_SETTING, String(clamped))
    }

    const hasKey = Boolean(this.settings.get(KEY_SETTING))
    const enabled =
      input.type === 'mock' ||
      (input.type === 'openai-compatible' &&
        input.baseUrl.trim().length > 0 &&
        input.model.trim().length > 0)
    const stored = this.providers.getConfig()
    const headers = stripOpenCodeSessionHeader(
      input.headers === undefined
        ? parseHeaders(stored?.headers_json)
        : sanitizeHeaders(input.headers),
      input.baseUrl,
    )

    this.providers.saveConfig({
      type: input.type,
      baseUrl: input.baseUrl.trim(),
      model: input.model.trim(),
      keyRef: hasKey ? `settings:${KEY_SETTING}` : null,
      headers,
      enabled,
    })

    getLogger('ai').info('provider.saved', {
      provider: input.type,
      model: input.model.trim(),
      endpoint: endpointHost(input.baseUrl.trim()),
      hasKey,
      headerNames: Object.keys(headers),
      enabled,
    })

    return this.getStatus()
  }

  async testConnection(): Promise<AiTestConnectionResult> {
    const status = this.getStatus()

    if (status.type === 'none' || !status.enabled) {
      return {
        ok: false,
        message: 'Configure and save a provider before testing the connection.',
        latencyMs: 0,
        model: status.model,
      }
    }

    try {
      const provider = await this.createProvider(status, openCodeSessionId('connection-test'))
      return await provider.testConnection()
    } catch (error) {
      const failure = toProviderError(error)
      getLogger('ai').warn('provider.test_failed', {
        ...providerLogFields(status),
        code: failure.code,
        message: failure.message,
      })
      return {
        ok: false,
        message: failure.message,
        latencyMs: 0,
        model: status.model,
      }
    }
  }

  /**
   * Lists the models advertised by the form's endpoint. The form values are
   * used directly so the list can be loaded before the provider is saved; the
   * stored key is reused when the form does not include a new one.
   */
  async listModels(input: AiModelsInput): Promise<AiModelSummary[]> {
    const baseUrl = input.baseUrl.trim()

    if (input.type === 'none') {
      throw new AiProviderError(
        'invalid_request',
        'Choose the mock or an OpenAI-compatible provider before loading models.',
      )
    }

    if (!baseUrl) {
      throw new AiProviderError('invalid_request', 'Enter a base URL before loading models.')
    }

    let parsed: URL

    try {
      parsed = new URL(baseUrl)
    } catch {
      throw new AiProviderError('invalid_request', 'Enter a valid HTTP or HTTPS base URL.')
    }

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new AiProviderError('invalid_request', 'Enter a valid HTTP or HTTPS base URL.')
    }

    const status = this.getStatus()
    const headers = stripOpenCodeSessionHeader(
      input.headers === undefined ? status.headers : sanitizeHeaders(input.headers),
      baseUrl,
    )
    const log = getLogger('ai')

    try {
      const provider =
        input.type === 'mock'
          ? createProvider({
              type: 'mock',
              baseUrl: '',
              model: 'mock',
              apiKey: '',
              contextWindow: status.contextWindow,
            })
          : createProvider({
              type: 'openai-compatible',
              baseUrl,
              model: '',
              apiKey: input.apiKey?.trim() || (await this.getApiKey()),
              contextWindow: status.contextWindow,
              headers,
              sessionId: openCodeSessionId(`models:${baseUrl}`),
              userAgent: this.userAgent,
            })
      const models = await provider.listModels()

      log.info('provider.models_listed', {
        endpoint: endpointHost(baseUrl),
        count: models.length,
        headerNames: Object.keys(headers),
      })

      return models
    } catch (error) {
      const failure = toProviderError(error)
      log.warn('provider.models_failed', {
        endpoint: endpointHost(baseUrl),
        code: failure.code,
        message: failure.message,
        headerNames: Object.keys(headers),
      })
      throw failure
    }
  }

  /** Preview is always available so learners can inspect what would be sent. */
  preview(request: AiRequest): AiPreview {
    const status = this.getStatus()

    try {
      return buildContext(request, {
        content: this.content,
        contextWindow: status.contextWindow,
      }).preview
    } catch (error) {
      throw new AiProviderError(
        'invalid_request',
        error instanceof Error ? error.message : 'The context could not be built.',
      )
    }
  }

  async run(
    request: AiRequest,
    requestId: string,
    onChunk: (text: string) => void,
  ): Promise<AiRunOutcome> {
    this.assertEnabled(request.feature)

    if (!this.limiter.acquire()) {
      throw new AiProviderError(
        'rate_limited',
        'Too many AI requests in the last minute. Wait a moment and try again.',
      )
    }

    const status = this.getStatus()

    if (!status.enabled) {
      throw new AiProviderError(
        'disabled',
        'AI is not configured. Add a provider in Settings, or use the mock provider.',
      )
    }

    let built: ReturnType<typeof buildContext>

    try {
      built = buildContext(request, {
        content: this.content,
        contextWindow: status.contextWindow,
      })
    } catch (error) {
      throw new AiProviderError(
        'invalid_request',
        error instanceof Error ? error.message : 'The context could not be built.',
      )
    }

    const provider = await this.createProvider(
      status,
      openCodeSessionId(conversationKeyFor(request)),
    )
    const liveStream = request.feature === 'designNotes'
    const log = getLogger('ai')
    let raw = ''

    log.info('ai.request', {
      feature: request.feature,
      ...providerLogFields(status),
    })

    this.active.set(requestId, provider)

    try {
      await provider.stream(
        {
          requestId,
          feature: request.feature,
          system: built.system,
          messages: built.messages,
          maxOutputTokens: built.preview.maxOutputTokens,
          temperature: 0.2,
          jsonSchema: aiJsonSchema(request.feature),
        },
        (text) => {
          raw += text
          if (liveStream) {
            onChunk(text)
          }
        },
      )
    } catch (error) {
      const failure = toProviderError(error)
      log.warn('ai.request_failed', {
        feature: request.feature,
        ...providerLogFields(status),
        code: failure.code,
        message: failure.message,
      })
      throw failure
    } finally {
      this.active.delete(requestId)
    }

    const parsed = parseStructuredOutput(request.feature, raw)
    log.info('ai.response', {
      feature: request.feature,
      characters: raw.length,
      parsed: parsed.ok,
      warning: parsed.error,
    })

    if (raw.trim().length === 0) {
      log.warn('ai.empty_response', {
        feature: request.feature,
        ...providerLogFields(status),
      })
    }

    const guarded = applyGuardrails(parsed.text, parsed.result, {
      feature: request.feature,
      hintLevel: built.hintLevel,
    })

    const warnings = [...guarded.warnings]

    if (parsed.error) {
      warnings.unshift(parsed.error)
    }

    const sanitized = this.sanitizeLine(request, guarded.result, warnings)
    const finalText =
      sanitized !== guarded.result && sanitized ? JSON.stringify(sanitized) : guarded.text

    // Short answers are buffered so the guardrails can run before anything is
    // shown. Design reviews stream live because they are long and low-risk.
    if (!liveStream) {
      onChunk(finalText)
    }

    return {
      text: finalText,
      result: sanitized,
      warning: warnings.length > 0 ? warnings.join(' ') : undefined,
    }
  }

  cancel(requestId: string): boolean {
    const provider = this.active.get(requestId)

    if (!provider) {
      return false
    }

    provider.cancel(requestId)
    return true
  }

  feedback(input: AiFeedbackInput): void {
    const status = this.getStatus()
    this.feedbackRepository.add({
      feature: input.feature,
      reason: input.reason,
      comment: input.comment,
      providerType: status.type,
      model: status.model,
    })
  }

  private assertEnabled(feature: AiFeature): void {
    const settings = this.appSettings.get()

    if (!settings.aiEnabled) {
      throw new AiProviderError('disabled', 'AI is turned off in Settings.')
    }

    if (!settings.aiFeatures[feature]) {
      throw new AiProviderError('disabled', `${featureLabels[feature]} is turned off in Settings.`)
    }
  }

  private getContextWindow(type: AiProviderType): number {
    const stored = this.settings.get(CONTEXT_WINDOW_SETTING)
    const parsed = stored ? Number(stored) : Number.NaN

    if (Number.isFinite(parsed) && parsed >= MIN_CONTEXT_WINDOW) {
      return Math.min(MAX_CONTEXT_WINDOW, Math.round(parsed))
    }

    return type === 'mock' ? MOCK_CONTEXT_WINDOW : DEFAULT_CONTEXT_WINDOW
  }

  private async createProvider(status: AiProviderStatus, sessionId: string): Promise<AiProvider> {
    const provider = createProvider({
      type: status.type,
      baseUrl: status.baseUrl,
      model: status.model,
      apiKey: await this.getApiKey(),
      contextWindow: status.contextWindow,
      headers: status.headers,
      sessionId,
      userAgent: this.userAgent,
    })

    if (!provider.available()) {
      throw new AiProviderError(
        'disabled',
        'The provider is missing a base URL or model. Check Settings.',
      )
    }

    return provider
  }

  private sanitizeLine(
    request: AiRequest,
    result: AiStructuredResult | undefined,
    warnings: string[],
  ): AiStructuredResult | undefined {
    if (!result || !('line' in result) || result.line === null) {
      return result
    }

    if (!('context' in request)) {
      return result
    }

    const lineCount = request.context.code.split('\n').length

    if (result.line < 1 || result.line > lineCount) {
      warnings.push('The cited line was outside the code, so it was cleared.')
      return { ...result, line: null }
    }

    return result
  }

  private async getApiKey(): Promise<string> {
    const stored = this.settings.get(KEY_SETTING)

    if (!stored) {
      return ''
    }

    if (!(await safeStorage.isAsyncEncryptionAvailable())) {
      throw new AiProviderError(
        'provider',
        'Encryption is unavailable; the stored API key cannot be read.',
      )
    }

    const decrypted = await safeStorage.decryptStringAsync(Buffer.from(stored, 'base64'))

    if (decrypted.shouldReEncrypt) {
      const reEncrypted = await safeStorage.encryptStringAsync(decrypted.result)
      this.settings.set(KEY_SETTING, reEncrypted.toString('base64'))
    }

    return decrypted.result
  }
}

export type { AiEvent }
