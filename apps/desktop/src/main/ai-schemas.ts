import { z } from 'zod'
import type { AiFeature, AiStructuredResult } from '../shared/types'

const confidence = z.enum(['low', 'medium', 'high'])
const shortText = z.string().min(1).max(600)
const paragraph = z.string().min(1).max(4000)

const explainSchema = z.object({
  summary: shortText,
  bugType: z.string().min(1).max(100),
  evidence: paragraph,
  line: z.number().int().nonnegative().nullable(),
  nextQuestion: shortText,
  confidence,
})

const hintSchema = z.object({
  observation: paragraph,
  insight: paragraph,
  nextStep: paragraph,
  concept: z.string().min(1).max(100),
  revealLevel: z.number().int().min(1).max(4),
})

const approachSchema = z.object({
  matchesIntendedPattern: z.boolean(),
  strengths: z.array(z.string().max(1000)).max(8),
  risks: z.array(z.string().max(1000)).max(8),
  suggestedQuestion: shortText,
})

const complexitySchema = z.object({
  time: z.string().min(1).max(100),
  space: z.string().min(1).max(100),
  reasoning: paragraph,
  confidence,
})

const mistakeTagIdSchema = z.enum([
  'off-by-one',
  'missed-edge-case',
  'wrong-complexity',
  'misread-problem',
  'data-structure-choice',
  'state-management',
  'syntax',
  'time-pressure',
])

const mistakeTagsSchema = z.object({
  suggestions: z
    .array(
      z.object({
        tagId: mistakeTagIdSchema,
        reason: z.string().min(1).max(400),
      }),
    )
    .max(3),
})

const explainBackSchema = z.object({
  verdict: z.enum(['solid', 'partial', 'incorrect']),
  strengths: z.array(z.string().max(1000)).max(6),
  gaps: z.array(z.string().max(1000)).max(6),
  nextQuestion: shortText,
})

const designDimensionSchema = z.object({
  name: z.string().min(1).max(200),
  score: z.number().int().min(1).max(4),
  evidence: paragraph,
  nextStep: z.string().min(1).max(1000),
})

const designReviewSchema = z.object({
  verdict: z.enum(['strong', 'promising', 'needs-work']),
  summary: paragraph,
  dimensions: z.array(designDimensionSchema).min(1).max(12),
  strengths: z.array(z.string().max(1000)).max(10),
  gaps: z.array(z.string().max(1000)).max(10),
  followUpQuestions: z.array(z.string().max(1000)).max(8),
})

const followUpSchema = z.object({
  question: z.string().min(1).max(1000),
})

const conceptSchema = z.object({
  explanation: paragraph,
  analogy: z.string().min(1).max(1200),
  example: paragraph,
  checkQuestion: shortText,
  relatedConcepts: z.array(z.string().min(1).max(120)).max(6),
})

export const aiOutputSchemas = {
  explain: explainSchema,
  hint: hintSchema,
  approach: approachSchema,
  complexity: complexitySchema,
  mistakeTags: mistakeTagsSchema,
  explainBack: explainBackSchema,
  designNotes: designReviewSchema,
  followUp: followUpSchema,
  concept: conceptSchema,
} satisfies Record<AiFeature, z.ZodTypeAny>

/** JSON Schema for providers that implement structured outputs. */
export function aiJsonSchema(feature: AiFeature): unknown {
  return z.toJSONSchema(aiOutputSchemas[feature])
}

export interface ParsedAiOutput {
  readonly ok: boolean
  readonly result?: AiStructuredResult
  readonly text: string
  readonly error?: string
}

interface JsonCandidate {
  readonly text: string
  readonly complete: boolean
}

function extractJsonObject(raw: string): JsonCandidate | null {
  const trimmed = raw.trim()
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed)
  const body = fenced?.[1] ?? trimmed
  const start = body.indexOf('{')

  if (start === -1) {
    return null
  }

  let depth = 0
  let inString = false
  let escaped = false

  for (let index = start; index < body.length; index += 1) {
    const character = body[index]

    if (inString) {
      if (escaped) {
        escaped = false
      } else if (character === '\\') {
        escaped = true
      } else if (character === '"') {
        inString = false
      }
      continue
    }

    if (character === '"') {
      inString = true
    } else if (character === '{') {
      depth += 1
    } else if (character === '}') {
      depth -= 1

      if (depth === 0) {
        return { text: body.slice(start, index + 1), complete: true }
      }
    }
  }

  return { text: body.slice(start), complete: false }
}

/**
 * Parses a model response against the feature's contract. A failure is a
 * normal outcome: the caller shows the raw text with a warning instead.
 */
export function parseStructuredOutput(feature: AiFeature, raw: string): ParsedAiOutput {
  const candidate = extractJsonObject(raw)

  if (!candidate) {
    const trimmed = raw.trim()

    return {
      ok: false,
      text: raw,
      error:
        trimmed.length === 0
          ? 'The provider returned an empty response. Check the model name and whether it supports streaming chat completions.'
          : 'The model returned text instead of a JSON object. The raw response is shown below.',
    }
  }

  if (!candidate.complete) {
    return {
      ok: false,
      text: raw,
      error:
        'The model response stopped before the JSON object was complete. The provider may have hit its output-token limit; try again, raise the model output budget, or choose a model with a larger response limit.',
    }
  }

  let parsed: unknown

  try {
    parsed = JSON.parse(candidate.text)
  } catch {
    return {
      ok: false,
      text: raw,
      error:
        'The model returned malformed JSON. The raw response is shown below; try again or choose a model that follows JSON output more reliably.',
    }
  }

  const validated = aiOutputSchemas[feature].safeParse(parsed)

  if (!validated.success) {
    const issues = validated.error.issues
      .slice(0, 3)
      .map((issue) => `${issue.path.join('.') || 'response'}: ${issue.message}`)
      .join('; ')

    return {
      ok: false,
      text: raw,
      error: `The model returned JSON that did not match the ${feature} contract (${issues}).`,
    }
  }

  return {
    ok: true,
    result: validated.data as AiStructuredResult,
    text: JSON.stringify(validated.data),
  }
}
