import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { emptyDesignNotes } from '../../shared/types'
import type { DesignNotes, StoredDesignReview } from '../../shared/types'
import { AppDatabase } from '../database'
import { DesignRepository } from './design'

function withDesign(run: (design: DesignRepository, database: AppDatabase) => void): void {
  const directory = mkdtempSync(join(tmpdir(), 'base-case-design-'))
  const database = new AppDatabase(directory)

  try {
    run(new DesignRepository(database), database)
  } finally {
    database.close()
    rmSync(directory, { recursive: true, force: true })
  }
}

const scenarioId = 'core/url-shortener'

const notes: DesignNotes = {
  text: 'Assumption: redirects are anonymous, and analytics can be eventually consistent.',
}

const review: StoredDesignReview = {
  review: {
    verdict: 'promising',
    summary: 'The read path is visible, but failure handling is missing.',
    dimensions: [
      {
        name: 'High-level architecture',
        score: 3,
        evidence: 'The canvas shows a client, API gateway, and cache.',
        nextStep: 'Show the cache fallback.',
      },
      {
        name: 'Failure modes',
        score: 2,
        evidence: 'No fallback is drawn for a cache outage.',
        nextStep: 'Add a store fallback path.',
      },
    ],
    strengths: ['Clear read path'],
    gaps: ['Missing failure fallback'],
    followUpQuestions: ['What happens when Redis is unavailable?'],
  },
  rawText: '{}',
  providerType: 'mock',
  model: 'mock',
  createdAt: '2026-12-11T10:00:00.000Z',
}

describe('DesignRepository', () => {
  it('returns an empty draft before the first save', () => {
    withDesign((design) => {
      expect(design.getDraft(scenarioId)).toEqual({
        scenarioId,
        sceneJson: '',
        notes: emptyDesignNotes,
        updatedAt: null,
      })
    })
  })

  it('merges partial draft saves', () => {
    withDesign((design) => {
      design.saveDraft({ scenarioId, sceneJson: '{"elements":[]}' })

      const afterScene = design.getDraft(scenarioId)
      expect(afterScene.sceneJson).toBe('{"elements":[]}')
      expect(afterScene.notes).toEqual(emptyDesignNotes)

      design.saveDraft({ scenarioId, notes })

      const merged = design.getDraft(scenarioId)
      expect(merged.sceneJson).toBe('{"elements":[]}')
      expect(merged.notes).toEqual(notes)
      expect(merged.updatedAt).toEqual(expect.any(String))
    })
  })

  it('reads notes from the old seven-section draft format', () => {
    withDesign((design, database) => {
      const now = new Date().toISOString()
      database.connection
        .prepare(
          `INSERT INTO design_attempts
           (id, scenario_id, scene_json, notes_json, rubric_json, status, created_at, updated_at)
           VALUES (?, ?, '{"elements":[]}', ?, '{}', 'draft', ?, ?)`,
        )
        .run(
          `draft:${scenarioId}`,
          scenarioId,
          JSON.stringify({
            requirements: 'Reads: 1B/day.',
            api: 'GET /:code',
            dataModel: '',
            architecture: 'Cache and store.',
            deepDives: '',
            tradeoffs: '',
            failureModes: 'Cache outage.',
          }),
          now,
          now,
        )

      expect(design.getDraft(scenarioId).notes.text).toContain('## Requirements\nReads: 1B/day.')
      expect(design.getDraft(scenarioId).notes.text).toContain('## API\nGET /:code')
    })
  })

  it('submits snapshots and lists them newest first', () => {
    withDesign((design) => {
      const first = design.submit({ scenarioId, sceneJson: '', notes })

      expect(first.aiReviewed).toBe(false)
      expect(first.aiScore).toBeNull()
      expect(design.listAttempts(scenarioId)).toHaveLength(1)

      const second = design.submit({
        scenarioId,
        sceneJson: '{"elements":[]}',
        notes: { text: 'Second attempt.' },
      })

      const attempts = design.listAttempts(scenarioId)
      expect(attempts).toHaveLength(2)
      expect(attempts[0]?.id).toBe(second.id)
      expect(attempts[1]?.id).toBe(first.id)

      const detail = design.getAttempt(second.id)
      expect(detail.sceneJson).toBe('{"elements":[]}')
      expect(detail.notes).toEqual({ text: 'Second attempt.' })
      expect(detail.aiReview).toBeNull()
    })
  })

  it('stores an AI review and exposes its average estimate', () => {
    withDesign((design) => {
      const attempt = design.submit({ scenarioId, sceneJson: '{"elements":[]}', notes })
      const updated = design.saveReview({ attemptId: attempt.id, review })

      expect(updated.aiReviewed).toBe(true)
      expect(updated.aiScore).toBe(2.5)
      expect(updated.aiReview).toEqual(review)

      const summary = design.listAttempts(scenarioId)[0]
      expect(summary?.aiReviewed).toBe(true)
      expect(summary?.aiScore).toBe(2.5)
    })
  })

  it('does not attach a review to a draft', () => {
    withDesign((design) => {
      design.saveDraft({ scenarioId, sceneJson: '{"elements":[]}' })

      expect(() =>
        design.saveReview({
          attemptId: '00000000-0000-4000-8000-000000000001',
          review,
        }),
      ).toThrow(/not found/)
    })
  })

  it('does not list drafts as attempts', () => {
    withDesign((design) => {
      design.saveDraft({ scenarioId, sceneJson: '{"elements":[]}' })

      expect(design.listAttempts(scenarioId)).toEqual([])
      expect(() => design.getAttempt('00000000-0000-4000-8000-000000000001')).toThrow(/not found/)
    })
  })

  it('round-trips a scene with more than 100 elements quickly', () => {
    withDesign((design) => {
      const elements = Array.from({ length: 150 }, (_, index) => ({
        id: `element-${index}`,
        type: 'rectangle',
        x: index * 10,
        y: index * 5,
        width: 40,
        height: 30,
      }))
      const sceneJson = JSON.stringify({
        type: 'excalidraw',
        version: 2,
        elements,
        appState: { viewBackgroundColor: '#ffffff' },
        files: {},
      })

      const started = Date.now()
      design.saveDraft({ scenarioId, sceneJson })
      const loaded = design.getDraft(scenarioId)
      const elapsed = Date.now() - started

      expect(loaded.sceneJson).toBe(sceneJson)
      expect((JSON.parse(loaded.sceneJson) as { elements: unknown[] }).elements).toHaveLength(150)
      // Windows CI can pause this process under parallel test load; keep the
      // assertion generous while still catching pathologically slow writes.
      expect(elapsed).toBeLessThan(5000)
    })
  })
})
