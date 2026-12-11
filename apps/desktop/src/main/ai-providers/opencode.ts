import { createHash } from 'node:crypto'
import type { AiRequest } from '../../shared/types'

/**
 * OpenCode Go requires a stable session id per conversation so it can route
 * requests and reuse prompt caches. The value is not authentication; the API
 * key handles that. We derive an opaque id from the app's conversation key.
 */
export function openCodeSessionId(conversationKey: string): string {
  const digest = createHash('sha256').update(conversationKey).digest('hex').slice(0, 32)
  return `ses_${digest}`
}

export function conversationKeyFor(request: AiRequest): string {
  if ('context' in request) {
    return `coding:${request.context.problemId}`
  }

  if ('design' in request) {
    return `design:${request.design.scenarioId}:${request.feature}`
  }

  return `concept:${request.concept.lessonId}`
}

export function isOpenCodeEndpoint(baseUrl: string): boolean {
  try {
    const hostname = new URL(baseUrl).hostname.toLowerCase()
    return hostname === 'opencode.ai' || hostname.endsWith('.opencode.ai')
  } catch {
    return false
  }
}

/** Removes a manually configured OpenCode session from displayed/saved headers. */
export function stripOpenCodeSessionHeader(
  headers: Readonly<Record<string, string>>,
  baseUrl: string,
): Record<string, string> {
  const next = { ...headers }

  if (!isOpenCodeEndpoint(baseUrl)) {
    return next
  }

  for (const key of Object.keys(next)) {
    if (key.toLowerCase() === 'x-opencode-session') {
      delete next[key]
    }
  }

  return next
}

function findHeader(headers: Readonly<Record<string, string>>, name: string): string | undefined {
  const target = name.toLowerCase()

  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === target && value.trim().length > 0) {
      return key
    }
  }

  return undefined
}

/**
 * Adds a stable session id and a real user agent for OpenCode endpoints. The
 * session is always generated per conversation; a manually supplied session
 * header is ignored so one hardcoded value cannot become a global session.
 */
export function applyOpenCodeHeaders(
  headers: Readonly<Record<string, string>>,
  baseUrl: string,
  sessionId: string,
  userAgent: string,
): Record<string, string> {
  if (!isOpenCodeEndpoint(baseUrl)) {
    return { ...headers }
  }

  const next = { ...headers }

  for (const key of Object.keys(next)) {
    if (key.toLowerCase() === 'x-opencode-session') {
      delete next[key]
    }
  }

  for (const key of Object.keys(next)) {
    if (key.toLowerCase() === 'user-agent' && next[key]?.trim().length === 0) {
      delete next[key]
    }
  }

  next['x-opencode-session'] = sessionId

  if (!findHeader(next, 'user-agent')) {
    next['User-Agent'] = userAgent
  }

  return next
}
