import { describe, expect, it } from 'vitest'
import { emptyDesignNotes } from '../shared/types'
import type { DesignAttemptDetail, DesignScenarioDetail, StoredDesignReview } from '../shared/types'
import { renderDesignAttemptMarkdown } from './design-export'

const scenario: DesignScenarioDetail = {
  id: 'core/url-shortener',
  slug: 'url-shortener',
  title: 'URL Shortener',
  difficulty: 'medium',
  tags: ['api-design', 'caching'],
  packId: 'core',
  packName: 'Core Interview Pack',
  source: 'bundled',
  prompt: 'Design a URL shortener.',
  requirements: { functional: ['Create'], nonFunctional: ['Fast'] },
  scale: { writesPerDay: 10_000_000, readsPerDay: 1_000_000_000, retentionYears: 5 },
  rubric: [
    {
      id: 'requirements',
      name: 'Requirements',
      description: 'Clarifies scope.',
      levels: { '1': 'Low', '2': 'Some', '3': 'Good', '4': 'Great' },
    },
    {
      id: 'api',
      name: 'API',
      description: 'Defines endpoints.',
      levels: { '1': 'Low', '2': 'Some', '3': 'Good', '4': 'Great' },
    },
  ],
  checklist: ['API', 'Data model'],
  reference: { markdown: '# Reference design\n\nUse a cache.', sceneJson: null },
  followUps: [],
  commonMistakes: [],
}

const aiReview: StoredDesignReview = {
  review: {
    verdict: 'promising',
    summary: 'The read path is clear, but failure handling is missing.',
    dimensions: [
      {
        name: 'Requirements',
        score: 3,
        evidence: 'Covers the main scope.',
        nextStep: 'Add measurable latency targets.',
      },
      {
        name: 'API',
        score: 4,
        evidence: 'Endpoints are visible on the canvas.',
        nextStep: 'Add error cases.',
      },
    ],
    strengths: ['Clear read path'],
    gaps: ['No cache fallback'],
    followUpQuestions: ['What happens when the cache is unavailable?'],
  },
  rawText: '{}',
  providerType: 'mock',
  model: 'mock',
  createdAt: '2026-12-11T10:00:00.000Z',
}

const attempt: DesignAttemptDetail = {
  id: '00000000-0000-4000-8000-000000000001',
  scenarioId: scenario.id,
  status: 'submitted',
  aiReviewed: true,
  aiScore: 3.5,
  createdAt: '2026-10-25T10:00:00.000Z',
  updatedAt: '2026-10-25T10:00:00.000Z',
  sceneJson: '{"elements":[]}',
  notes: { text: 'Writes: 10M/day. | API: POST /links.' },
  aiReview,
}

describe('renderDesignAttemptMarkdown', () => {
  it('renders the prompt, freeform notes, AI review, and reference', () => {
    const markdown = renderDesignAttemptMarkdown(scenario, attempt)

    expect(markdown).toContain('# URL Shortener — design attempt')
    expect(markdown).toContain('## Notes')
    expect(markdown).toContain('Writes: 10M/day. | API: POST /links.')
    expect(markdown).toContain('## AI review')
    expect(markdown).toContain('Verdict: promising')
    expect(markdown).toContain('| Requirements | 3 / 4 | Covers the main scope.')
    expect(markdown).toContain('| API | 4 / 4 | Endpoints are visible on the canvas.')
    expect(markdown).toContain('### Strengths')
    expect(markdown).toContain('### Gaps')
    expect(markdown).toContain('### Follow-up questions')
    expect(markdown).toContain('# Reference design')
    expect(markdown).toContain('Use a cache.')
  })

  it('marks empty notes explicitly', () => {
    const markdown = renderDesignAttemptMarkdown(scenario, {
      ...attempt,
      notes: { ...emptyDesignNotes },
    })

    expect(markdown).toContain('_Not filled in._')
  })

  it('handles an unparsed AI response', () => {
    const markdown = renderDesignAttemptMarkdown(scenario, {
      ...attempt,
      aiReviewed: true,
      aiScore: null,
      aiReview: {
        rawText: 'not json',
        warning: 'The model returned text instead of a JSON object.',
        providerType: 'mock',
        model: 'mock',
        createdAt: '2026-12-11T10:00:00.000Z',
      },
    })

    expect(markdown).toContain('could not be parsed')
    expect(markdown).toContain('The model returned text instead of a JSON object.')
  })
})
