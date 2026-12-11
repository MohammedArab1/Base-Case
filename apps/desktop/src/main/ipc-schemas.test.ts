import { describe, expect, it } from 'vitest'
import { emptyDesignNotes } from '../shared/types'
import {
  aiModelsInputSchema,
  aiRequestSchema,
  saveDesignReviewSchema,
  setLessonCompleteSchema,
  submitDesignSchema,
} from './ipc-schemas'

const design = {
  scenarioId: 'core/url-shortener',
  notes: { ...emptyDesignNotes },
}

describe('aiRequestSchema', () => {
  it('accepts a design request with an unscored rubric', () => {
    const result = aiRequestSchema.safeParse({
      feature: 'designNotes',
      design: {
        ...design,
        rubric: { requirements: { score: 0, evidence: '' } },
      },
    })

    expect(result.success).toBe(true)
  })

  it('accepts a hint request with prior hints and a question', () => {
    const result = aiRequestSchema.safeParse({
      feature: 'hint',
      context: {
        problemId: 'core/pair-sum',
        language: 'python',
        code: 'def pair_sum(): pass',
        hintLevel: 2,
        priorHints: ['You are scanning every pair.'],
        question: 'What should I store?',
      },
    })

    expect(result.success).toBe(true)
  })

  it('rejects a hint level outside 1-4', () => {
    const result = aiRequestSchema.safeParse({
      feature: 'hint',
      context: {
        problemId: 'core/pair-sum',
        language: 'python',
        code: 'x',
        hintLevel: 5,
      },
    })

    expect(result.success).toBe(false)
  })

  it('accepts a lesson clarification with a focus section', () => {
    const result = aiRequestSchema.safeParse({
      feature: 'concept',
      concept: {
        lessonId: 'core/hash-maps',
        section: 'The complement trick',
        question: 'Why check before inserting?',
      },
    })

    expect(result.success).toBe(true)
  })

  it('rejects a lesson clarification without a question', () => {
    const result = aiRequestSchema.safeParse({
      feature: 'concept',
      concept: { lessonId: 'core/hash-maps', question: '' },
    })

    expect(result.success).toBe(false)
  })

  it('validates lesson completion payloads', () => {
    expect(
      setLessonCompleteSchema.safeParse({ lessonId: 'core/big-o', completed: true }).success,
    ).toBe(true)
    expect(
      setLessonCompleteSchema.safeParse({ lessonId: 'not-namespaced', completed: true }).success,
    ).toBe(false)
  })

  it('validates model list requests', () => {
    expect(
      aiModelsInputSchema.safeParse({
        type: 'openai-compatible',
        baseUrl: 'https://api.example.com/v1',
        headers: { 'x-opencode-session': 'session-123' },
        apiKey: 'sk-test',
      }).success,
    ).toBe(true)
    expect(aiModelsInputSchema.safeParse({ type: 'openai-compatible', baseUrl: 42 }).success).toBe(
      false,
    )
  })

  it('accepts freeform design notes and a canvas transcript request', () => {
    expect(
      submitDesignSchema.safeParse({
        scenarioId: 'core/url-shortener',
        sceneJson: '{"elements":[]}',
        notes: { ...emptyDesignNotes },
      }).success,
    ).toBe(true)

    expect(
      aiRequestSchema.safeParse({
        feature: 'designNotes',
        design: {
          scenarioId: 'core/url-shortener',
          sceneJson: '{"elements":[]}',
          notes: { text: 'Analytics is eventually consistent.' },
        },
      }).success,
    ).toBe(true)
  })

  it('validates a persisted AI design review', () => {
    const review = {
      attemptId: '00000000-0000-4000-8000-000000000001',
      review: {
        review: {
          verdict: 'promising',
          summary: 'The read path is visible.',
          dimensions: [
            {
              name: 'Failure modes',
              score: 2,
              evidence: 'No fallback is drawn.',
              nextStep: 'Add the fallback.',
            },
          ],
          strengths: ['Clear read path'],
          gaps: ['No fallback'],
          followUpQuestions: ['What happens when Redis is down?'],
        },
        rawText: '{}',
        providerType: 'mock',
        model: 'mock',
        createdAt: '2026-12-11T10:00:00.000Z',
      },
    }

    expect(saveDesignReviewSchema.safeParse(review).success).toBe(true)
    expect(
      saveDesignReviewSchema.safeParse({
        ...review,
        review: { ...review.review, providerType: 'not-a-provider' },
      }).success,
    ).toBe(false)
  })

  it('rejects a design feature carrying a coding context', () => {
    const result = aiRequestSchema.safeParse({
      feature: 'followUp',
      context: {
        problemId: 'core/pair-sum',
        language: 'python',
        code: 'x',
      },
    })

    expect(result.success).toBe(false)
  })
})
