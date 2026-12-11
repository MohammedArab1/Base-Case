import { randomUUID } from 'node:crypto'
import { emptyDesignNotes, legacyDesignNoteSections } from '../../shared/types'
import type {
  AiDesignReviewResult,
  AiProviderType,
  DesignAttemptDetail,
  DesignAttemptSummary,
  DesignDraft,
  DesignNotes,
  DesignScenePayload,
  SaveDesignDraftInput,
  SaveDesignReviewInput,
  StoredDesignReview,
  SubmitDesignInput,
} from '../../shared/types'
import type { AppDatabase } from '../database'

interface DesignAttemptRow {
  readonly id: string
  readonly scenario_id: string
  readonly scene_json: string
  readonly notes_json: string
  readonly rubric_json: string
  readonly ai_review_json: string | null
  readonly status: string
  readonly created_at: string
  readonly updated_at: string
}

function draftId(scenarioId: string): string {
  return `draft:${scenarioId}`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseNotes(raw: string): DesignNotes {
  try {
    const parsed: unknown = JSON.parse(raw)

    if (typeof parsed === 'string') {
      return { text: parsed }
    }

    if (!isRecord(parsed)) {
      return { ...emptyDesignNotes }
    }

    if (typeof parsed.text === 'string') {
      return { text: parsed.text }
    }

    // Older drafts stored seven separate note sections. Fold them into one
    // readable text block so the canvas-first workspace can still open them.
    const sections = legacyDesignNoteSections
      .map((section) => {
        const value = parsed[section.id]
        return typeof value === 'string' && value.trim().length > 0
          ? `## ${section.label}\n${value.trim()}`
          : ''
      })
      .filter(Boolean)

    return sections.length > 0 ? { text: sections.join('\n\n') } : { ...emptyDesignNotes }
  } catch {
    return { ...emptyDesignNotes }
  }
}

function isProviderType(value: unknown): value is AiProviderType {
  return value === 'none' || value === 'mock' || value === 'openai-compatible'
}

function isReviewResult(value: unknown): value is AiDesignReviewResult {
  return (
    isRecord(value) &&
    (value.verdict === 'strong' ||
      value.verdict === 'promising' ||
      value.verdict === 'needs-work') &&
    typeof value.summary === 'string' &&
    Array.isArray(value.dimensions) &&
    Array.isArray(value.strengths) &&
    Array.isArray(value.gaps) &&
    Array.isArray(value.followUpQuestions)
  )
}

function parseReview(raw: string | null): StoredDesignReview | null {
  if (!raw) {
    return null
  }

  try {
    const parsed: unknown = JSON.parse(raw)

    if (!isRecord(parsed)) {
      return null
    }

    if (
      typeof parsed.rawText !== 'string' ||
      typeof parsed.model !== 'string' ||
      typeof parsed.createdAt !== 'string' ||
      !isProviderType(parsed.providerType)
    ) {
      return null
    }

    return {
      ...(isReviewResult(parsed.review) ? { review: parsed.review } : {}),
      rawText: parsed.rawText,
      ...(typeof parsed.warning === 'string' ? { warning: parsed.warning } : {}),
      providerType: parsed.providerType,
      model: parsed.model,
      createdAt: parsed.createdAt,
    }
  } catch {
    return null
  }
}

function reviewScore(review: StoredDesignReview | null): number | null {
  const scores = (review?.review?.dimensions ?? [])
    .map((dimension) => dimension.score)
    .filter((score) => Number.isFinite(score) && score >= 1)

  if (scores.length === 0) {
    return null
  }

  const average = scores.reduce((sum, score) => sum + score, 0) / scores.length
  return Math.round(average * 10) / 10
}

function toSummary(row: DesignAttemptRow): DesignAttemptSummary {
  const review = parseReview(row.ai_review_json)

  return {
    id: row.id,
    scenarioId: row.scenario_id,
    status: row.status,
    aiReviewed: review !== null,
    aiScore: reviewScore(review),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export class DesignRepository {
  constructor(private readonly database: AppDatabase) {}

  getScene(): DesignScenePayload {
    const row = this.database.connection
      .prepare("SELECT scene_json, updated_at FROM design_scenes WHERE id = 'sandbox'")
      .get() as { scene_json?: string; updated_at?: string } | undefined

    return {
      sceneJson: row?.scene_json ?? null,
      updatedAt: row?.updated_at ?? null,
    }
  }

  saveScene(sceneJson: string): void {
    const now = new Date().toISOString()
    this.database.connection
      .prepare(
        `INSERT INTO design_scenes (id, scene_json, updated_at)
         VALUES ('sandbox', ?, ?)
         ON CONFLICT(id)
         DO UPDATE SET scene_json = excluded.scene_json, updated_at = excluded.updated_at`,
      )
      .run(sceneJson, now)
  }

  getDraft(scenarioId: string): DesignDraft {
    const row = this.database.connection
      .prepare('SELECT * FROM design_attempts WHERE id = ?')
      .get(draftId(scenarioId)) as DesignAttemptRow | undefined

    if (!row) {
      return {
        scenarioId,
        sceneJson: '',
        notes: { ...emptyDesignNotes },
        updatedAt: null,
      }
    }

    return {
      scenarioId,
      sceneJson: row.scene_json,
      notes: parseNotes(row.notes_json),
      updatedAt: row.updated_at,
    }
  }

  saveDraft(input: SaveDesignDraftInput): DesignDraft {
    const existing = this.getDraft(input.scenarioId)
    const now = new Date().toISOString()
    const sceneJson = input.sceneJson ?? existing.sceneJson
    const notes = input.notes ?? existing.notes

    this.database.connection
      .prepare(
        `INSERT INTO design_attempts
         (id, scenario_id, scene_json, notes_json, rubric_json, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, '{}', 'draft', ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           scene_json = excluded.scene_json,
           notes_json = excluded.notes_json,
           updated_at = excluded.updated_at`,
      )
      .run(draftId(input.scenarioId), input.scenarioId, sceneJson, JSON.stringify(notes), now, now)

    return {
      scenarioId: input.scenarioId,
      sceneJson,
      notes,
      updatedAt: now,
    }
  }

  submit(input: SubmitDesignInput): DesignAttemptSummary {
    const id = randomUUID()
    const now = new Date().toISOString()

    this.database.connection
      .prepare(
        `INSERT INTO design_attempts
         (id, scenario_id, scene_json, notes_json, rubric_json, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, '{}', 'submitted', ?, ?)`,
      )
      .run(id, input.scenarioId, input.sceneJson, JSON.stringify(input.notes), now, now)

    return {
      id,
      scenarioId: input.scenarioId,
      status: 'submitted',
      aiReviewed: false,
      aiScore: null,
      createdAt: now,
      updatedAt: now,
    }
  }

  saveReview(input: SaveDesignReviewInput): DesignAttemptDetail {
    const result = this.database.connection
      .prepare(
        `UPDATE design_attempts
         SET ai_review_json = ?, updated_at = ?
         WHERE id = ? AND status = 'submitted'`,
      )
      .run(JSON.stringify(input.review), new Date().toISOString(), input.attemptId)

    if (result.changes === 0) {
      throw new Error('Design attempt not found.')
    }

    return this.getAttempt(input.attemptId)
  }

  listAttempts(scenarioId: string): DesignAttemptSummary[] {
    const rows = this.database.connection
      .prepare(
        `SELECT * FROM design_attempts
         WHERE scenario_id = ? AND status = 'submitted'
         ORDER BY created_at DESC, rowid DESC`,
      )
      .all(scenarioId) as unknown as DesignAttemptRow[]

    return rows.map((row) => toSummary(row))
  }

  getAttempt(attemptId: string): DesignAttemptDetail {
    const row = this.database.connection
      .prepare("SELECT * FROM design_attempts WHERE id = ? AND status = 'submitted'")
      .get(attemptId) as DesignAttemptRow | undefined

    if (!row) {
      throw new Error('Design attempt not found.')
    }

    return {
      ...toSummary(row),
      sceneJson: row.scene_json,
      notes: parseNotes(row.notes_json),
      aiReview: parseReview(row.ai_review_json),
    }
  }
}
