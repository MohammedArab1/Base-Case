import { createServer } from 'node:http'
import type { IncomingHttpHeaders } from 'node:http'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { OpenAiCompatibleProvider } from './openai-compatible'

describe('OpenAiCompatibleProvider', () => {
  const servers: ReturnType<typeof createServer>[] = []

  afterEach(async () => {
    await Promise.all(
      servers.splice(0).map(
        (server) =>
          new Promise<void>((resolve) => {
            server.close(() => resolve())
          }),
      ),
    )
  })

  it('includes the provider response in a 401 message and sends custom headers', async () => {
    const received: IncomingHttpHeaders[] = []
    const server = createServer((request, response) => {
      received.push(request.headers)
      response.writeHead(401, { 'Content-Type': 'application/json' })
      response.end(
        JSON.stringify({
          type: 'error',
          error: {
            type: 'MissingSessionID',
            message: 'Request is missing x-opencode-session and cannot be routed efficiently.',
          },
        }),
      )
    })
    servers.push(server)
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()

    if (!address || typeof address === 'string') {
      throw new Error('Could not bind the test server.')
    }

    const provider = new OpenAiCompatibleProvider({
      baseUrl: `http://127.0.0.1:${address.port}/v1`,
      model: 'test-model',
      apiKey: 'sk-secret-value',
      contextWindow: 8192,
      headers: { 'x-opencode-session': 'session-123' },
    })

    const result = await provider.testConnection()

    expect(result.ok).toBe(false)
    expect(result.message).toContain('401')
    expect(result.message).toContain('MissingSessionID')
    expect(result.message).toContain('Request is missing x-opencode-session')
    expect(result.message).not.toContain('sk-secret-value')
    expect(received).toHaveLength(1)
    expect(received[0]?.['x-opencode-session']).toBe('session-123')
    expect(received[0]?.authorization).toBe('Bearer sk-secret-value')
  })

  it('reads JSON content parts and bare JSON stream lines', async () => {
    const server = createServer((_request, response) => {
      response.writeHead(200, { 'Content-Type': 'text/event-stream' })
      response.end(
        [
          JSON.stringify({ choices: [{ delta: { content: [{ text: 'hello ' }] } }] }),
          JSON.stringify({ choices: [{ delta: { content: 'world' } }] }),
        ]
          .map((event) => `${event}\n\n`)
          .join(''),
      )
    })
    servers.push(server)
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()

    if (!address || typeof address === 'string') {
      throw new Error('Could not bind the test server.')
    }

    const provider = new OpenAiCompatibleProvider({
      baseUrl: `http://127.0.0.1:${address.port}/v1`,
      model: 'test-model',
      apiKey: '',
      contextWindow: 8192,
    })
    const chunks: string[] = []

    await provider.stream(
      {
        requestId: 'test-stream',
        feature: 'explain',
        system: 'system',
        messages: [],
        maxOutputTokens: 20,
        temperature: 0,
      },
      (text) => chunks.push(text),
    )

    expect(chunks.join('')).toBe('hello world')
  })

  it('reads a final SSE event without a trailing newline', async () => {
    const server = createServer((_request, response) => {
      response.writeHead(200, { 'Content-Type': 'text/event-stream' })
      response.end(`data: ${JSON.stringify({ choices: [{ delta: { content: 'last event' } }] })}`)
    })
    servers.push(server)
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()

    if (!address || typeof address === 'string') {
      throw new Error('Could not bind the test server.')
    }

    const provider = new OpenAiCompatibleProvider({
      baseUrl: `http://127.0.0.1:${address.port}/v1`,
      model: 'test-model',
      apiKey: '',
      contextWindow: 8192,
    })
    const chunks: string[] = []

    await provider.stream(
      {
        requestId: 'test-final-line',
        feature: 'explain',
        system: 'system',
        messages: [],
        maxOutputTokens: 20,
        temperature: 0,
      },
      (text) => chunks.push(text),
    )

    expect(chunks.join('')).toBe('last event')
  })

  it('reads NDJSON stream lines without blank separators', async () => {
    const server = createServer((_request, response) => {
      response.writeHead(200, { 'Content-Type': 'application/x-ndjson' })
      response.end(
        [
          JSON.stringify({ choices: [{ delta: { content: 'hello ' } }] }),
          JSON.stringify({ choices: [{ delta: { content: 'ndjson' } }] }),
        ].join('\n'),
      )
    })
    servers.push(server)
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()

    if (!address || typeof address === 'string') {
      throw new Error('Could not bind the test server.')
    }

    const provider = new OpenAiCompatibleProvider({
      baseUrl: `http://127.0.0.1:${address.port}/v1`,
      model: 'test-model',
      apiKey: '',
      contextWindow: 8192,
    })
    const chunks: string[] = []

    await provider.stream(
      {
        requestId: 'test-ndjson',
        feature: 'explain',
        system: 'system',
        messages: [],
        maxOutputTokens: 20,
        temperature: 0,
      },
      (text) => chunks.push(text),
    )

    expect(chunks.join('')).toBe('hello ndjson')
  })

  it('retries once without streaming when the stream is empty', async () => {
    const bodies: Array<Record<string, unknown>> = []
    const server = createServer((request, response) => {
      let raw = ''
      request.on('data', (chunk: Buffer) => {
        raw += chunk.toString()
      })
      request.on('end', () => {
        const body = JSON.parse(raw) as Record<string, unknown>
        bodies.push(body)

        if (body.stream === true) {
          response.writeHead(200, { 'Content-Type': 'text/event-stream' })
          response.end('data: [DONE]\n\n')
          return
        }

        response.writeHead(200, { 'Content-Type': 'application/json' })
        response.end(
          JSON.stringify({
            choices: [{ message: { content: 'fallback response' }, finish_reason: 'stop' }],
          }),
        )
      })
    })
    servers.push(server)
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()

    if (!address || typeof address === 'string') {
      throw new Error('Could not bind the test server.')
    }

    const provider = new OpenAiCompatibleProvider({
      baseUrl: `http://127.0.0.1:${address.port}/v1`,
      model: 'test-model',
      apiKey: '',
      contextWindow: 8192,
    })
    const chunks: string[] = []

    await provider.stream(
      {
        requestId: 'test-empty-stream',
        feature: 'explain',
        system: 'system',
        messages: [],
        maxOutputTokens: 20,
        temperature: 0,
      },
      (text) => chunks.push(text),
    )

    expect(chunks.join('')).toBe('fallback response')
    expect(bodies).toHaveLength(2)
    expect(bodies[0]?.stream).toBe(true)
    expect(bodies[1]?.stream).toBe(false)
  })

  it('adds OpenCode session and user-agent headers automatically', async () => {
    const headers: Headers[] = []
    const originalFetch = globalThis.fetch
    vi.stubGlobal(
      'fetch',
      async (
        _input: Parameters<typeof fetch>[0],
        init?: Parameters<typeof fetch>[1],
      ): Promise<Response> => {
        headers.push(new Headers(init?.headers))
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: 'ok' }, finish_reason: 'stop' }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      },
    )

    try {
      const provider = new OpenAiCompatibleProvider({
        baseUrl: 'https://opencode.ai/zen/go/v1',
        model: 'test-model',
        apiKey: 'sk-test',
        contextWindow: 8192,
        sessionId: 'ses_generated',
        userAgent: 'BaseCase/0.0.0-test',
      })

      await provider.stream(
        {
          requestId: 'test-opencode',
          feature: 'explain',
          system: 'system',
          messages: [],
          maxOutputTokens: 20,
          temperature: 0,
        },
        () => undefined,
      )
    } finally {
      globalThis.fetch = originalFetch
      vi.unstubAllGlobals()
    }

    expect(headers).toHaveLength(1)
    expect(headers[0]?.get('x-opencode-session')).toBe('ses_generated')
    expect(headers[0]?.get('user-agent')).toBe('BaseCase/0.0.0-test')
  })

  it('lists models from GET /models with auth and custom headers', async () => {
    const requests: { url?: string; headers: IncomingHttpHeaders }[] = []
    const server = createServer((request, response) => {
      requests.push({ url: request.url, headers: request.headers })
      response.writeHead(200, { 'Content-Type': 'application/json' })
      response.end(
        JSON.stringify({
          object: 'list',
          data: [{ id: 'z-model', owned_by: 'org' }, { id: 'a-model' }, { id: 'a-model' }],
        }),
      )
    })
    servers.push(server)
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()

    if (!address || typeof address === 'string') {
      throw new Error('Could not bind the test server.')
    }

    const provider = new OpenAiCompatibleProvider({
      baseUrl: `http://127.0.0.1:${address.port}/v1`,
      model: 'test-model',
      apiKey: 'sk-secret-value',
      contextWindow: 8192,
      headers: { 'x-opencode-session': 'session-123' },
    })

    const models = await provider.listModels()

    expect(models).toEqual([{ id: 'a-model' }, { id: 'z-model', ownedBy: 'org' }])
    expect(requests).toHaveLength(1)
    expect(requests[0]?.url).toBe('/v1/models')
    expect(requests[0]?.headers.authorization).toBe('Bearer sk-secret-value')
    expect(requests[0]?.headers['x-opencode-session']).toBe('session-123')
  })

  it('explains a missing models endpoint', async () => {
    const server = createServer((_request, response) => {
      response.writeHead(404, { 'Content-Type': 'application/json' })
      response.end(JSON.stringify({ error: { message: 'not found' } }))
    })
    servers.push(server)
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()

    if (!address || typeof address === 'string') {
      throw new Error('Could not bind the test server.')
    }

    const provider = new OpenAiCompatibleProvider({
      baseUrl: `http://127.0.0.1:${address.port}/v1`,
      model: 'test-model',
      apiKey: '',
      contextWindow: 8192,
    })

    await expect(provider.listModels()).rejects.toMatchObject({
      code: 'provider',
      message: expect.stringContaining('GET /models'),
    })
  })
})
