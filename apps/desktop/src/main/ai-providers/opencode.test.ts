import { describe, expect, it } from 'vitest'
import type { AiRequest } from '../../shared/types'
import {
  applyOpenCodeHeaders,
  conversationKeyFor,
  isOpenCodeEndpoint,
  openCodeSessionId,
  stripOpenCodeSessionHeader,
} from './opencode'

describe('openCodeSessionId', () => {
  it('derives a stable opaque id from a conversation key', () => {
    const first = openCodeSessionId('coding:core/pair-sum')
    const second = openCodeSessionId('coding:core/pair-sum')

    expect(first).toBe(second)
    expect(first).toMatch(/^ses_[0-9a-f]{32}$/)
    expect(openCodeSessionId('coding:core/other')).not.toBe(first)
  })
})

describe('isOpenCodeEndpoint', () => {
  it('recognizes OpenCode hosts only', () => {
    expect(isOpenCodeEndpoint('https://opencode.ai/zen/go/v1')).toBe(true)
    expect(isOpenCodeEndpoint('https://api.opencode.ai/zen/go/v1')).toBe(true)
    expect(isOpenCodeEndpoint('https://example.com/v1')).toBe(false)
    expect(isOpenCodeEndpoint('not a url')).toBe(false)
  })
})

describe('conversationKeyFor', () => {
  it('keeps one stable key per coding problem, design feature, or lesson', () => {
    const coding: AiRequest = {
      feature: 'explain',
      context: { problemId: 'core/pair-sum', language: 'python', code: 'x' },
    }
    const design: AiRequest = {
      feature: 'followUp',
      design: { scenarioId: 'core/url-shortener', notes: { text: '' } },
    }
    const concept: AiRequest = {
      feature: 'concept',
      concept: { lessonId: 'core/hash-maps', question: 'Why?' },
    }

    expect(conversationKeyFor(coding)).toBe('coding:core/pair-sum')
    expect(conversationKeyFor(design)).toBe('design:core/url-shortener:followUp')
    expect(conversationKeyFor(concept)).toBe('concept:core/hash-maps')
  })
})

describe('applyOpenCodeHeaders', () => {
  it('adds the generated session and user agent for OpenCode endpoints', () => {
    expect(
      applyOpenCodeHeaders(
        { 'Content-Type': 'application/json' },
        'https://opencode.ai/zen/go/v1',
        'ses_generated',
        'BaseCase/0.0.0-test',
      ),
    ).toEqual({
      'Content-Type': 'application/json',
      'x-opencode-session': 'ses_generated',
      'User-Agent': 'BaseCase/0.0.0-test',
    })
  })

  it('replaces a manually supplied OpenCode session with the generated one', () => {
    expect(
      applyOpenCodeHeaders(
        {
          'X-OpenCode-Session': 'ses_custom',
          'user-agent': 'custom-agent/1.0',
        },
        'https://opencode.ai/zen/go/v1',
        'ses_generated',
        'BaseCase/0.0.0-test',
      ),
    ).toEqual({
      'x-opencode-session': 'ses_generated',
      'user-agent': 'custom-agent/1.0',
    })
  })

  it('does not add OpenCode headers to unrelated endpoints', () => {
    expect(
      applyOpenCodeHeaders(
        { 'Content-Type': 'application/json' },
        'https://example.com/v1',
        'ses_generated',
        'BaseCase/0.0.0-test',
      ),
    ).toEqual({ 'Content-Type': 'application/json' })
  })
})

describe('stripOpenCodeSessionHeader', () => {
  it('removes a manual session header for OpenCode endpoints only', () => {
    expect(
      stripOpenCodeSessionHeader(
        { 'X-OpenCode-Session': 'ses_custom', 'x-custom': '1' },
        'https://opencode.ai/zen/go/v1',
      ),
    ).toEqual({ 'x-custom': '1' })

    expect(
      stripOpenCodeSessionHeader({ 'x-opencode-session': 'ses_custom' }, 'https://example.com/v1'),
    ).toEqual({ 'x-opencode-session': 'ses_custom' })
  })
})
