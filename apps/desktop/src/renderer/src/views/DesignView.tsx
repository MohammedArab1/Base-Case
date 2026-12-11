import { useCallback, useEffect, useRef, useState } from 'react'
import type { JSX } from 'react'
import {
  Excalidraw,
  exportToBlob,
  hashElementsVersion,
  serializeAsJSON,
} from '@excalidraw/excalidraw'
import type {
  ExcalidrawImperativeAPI,
  ExcalidrawInitialDataState,
} from '@excalidraw/excalidraw/types'
import '@excalidraw/excalidraw/index.css'
import { emptyDesignNotes } from '../../../shared/types'
import type {
  DesignAttemptDetail,
  DesignAttemptSummary,
  DesignNotes,
  DesignScenarioDetail,
  DesignScenarioSummary,
} from '../../../shared/types'
import { DesignAiReview } from '../components/DesignAiReview'
import { DesignCanvasPreview } from '../components/DesignCanvasPreview'
import { DesignInterviewer } from '../components/DesignInterviewer'
import { Markdown } from '../components/Markdown'
import { useSettings } from '../settings'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'

type ExportOptions = Parameters<typeof exportToBlob>[0]
type Phase = 'design' | 'review'
type Drawer = 'brief' | 'notes' | 'interviewer' | null

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error ?? new Error('Could not read the PNG blob.'))
    reader.readAsDataURL(blob)
  })
}

function parseScene(sceneJson: string): ExcalidrawInitialDataState | undefined {
  if (!sceneJson) {
    return undefined
  }

  try {
    return JSON.parse(sceneJson) as ExcalidrawInitialDataState
  } catch {
    return undefined
  }
}

function sceneHasContent(sceneJson: string): boolean {
  try {
    const parsed = JSON.parse(sceneJson) as { elements?: unknown }
    return (
      Array.isArray(parsed.elements) &&
      parsed.elements.some(
        (element) =>
          element !== null &&
          typeof element === 'object' &&
          (element as { isDeleted?: boolean }).isDeleted !== true,
      )
    )
  } catch {
    return false
  }
}

function difficultyClass(difficulty: DesignScenarioSummary['difficulty']): string {
  return `difficulty difficulty-${difficulty}`
}

function formatScale(scale: DesignScenarioDetail['scale']): string {
  const format = (value: number): string =>
    new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(value)

  return `${format(scale.writesPerDay)} writes/day · ${format(scale.readsPerDay)} reads/day · ${scale.retentionYears}-year retention`
}

interface DesignViewProps {
  readonly selectedScenarioId: string | null
  readonly onSelectScenario: (scenarioId: string | null) => void
}

export function DesignView({ selectedScenarioId, onSelectScenario }: DesignViewProps): JSX.Element {
  const [scenarios, setScenarios] = useState<readonly DesignScenarioSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false

    void window.baseCase.design
      .listScenarios()
      .then((nextScenarios) => {
        if (!cancelled) {
          setScenarios(nextScenarios)
        }
      })
      .catch((loadError: unknown) => {
        if (!cancelled) {
          setError(loadError instanceof Error ? loadError.message : String(loadError))
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false)
        }
      })

    return () => {
      cancelled = true
    }
  }, [])

  if (selectedScenarioId) {
    return (
      <DesignWorkspace
        key={selectedScenarioId}
        scenarioId={selectedScenarioId}
        onBack={() => onSelectScenario(null)}
      />
    )
  }

  return (
    <div className="workspace-stack">
      <div className="list-toolbar">
        <div>
          <h2>Design scenarios</h2>
          <p className="muted">
            {scenarios.length} {scenarios.length === 1 ? 'scenario' : 'scenarios'} · draw, ask for
            follow-ups, submit, and compare
          </p>
        </div>
      </div>

      {error ? (
        <div className="callout callout-error" role="alert">
          <strong>Could not load design scenarios.</strong>
          <p>{error}</p>
        </div>
      ) : null}

      {loading ? (
        <p className="muted">Loading scenarios…</p>
      ) : scenarios.length === 0 ? (
        <section className="empty-state">
          <h2>No design scenarios yet</h2>
          <p>Install a content pack with design scenarios to start practicing.</p>
        </section>
      ) : (
        <div className="problem-list">
          {scenarios.map((scenario) => (
            <button
              key={scenario.id}
              type="button"
              className="problem-row"
              onClick={() => onSelectScenario(scenario.id)}
              data-testid="design-scenario"
            >
              <span className="problem-main">
                <span className="problem-title">{scenario.title}</span>
                <span className="problem-meta">
                  {scenario.tags.map((tag) => (
                    <span className="tag" key={tag}>
                      {tag}
                    </span>
                  ))}
                  <span className="tag tag-pack">{scenario.packName}</span>
                </span>
              </span>
              <span className={difficultyClass(scenario.difficulty)}>{scenario.difficulty}</span>
              <span className="problem-arrow" aria-hidden="true">
                →
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function DesignWorkspace({
  scenarioId,
  onBack,
}: {
  readonly scenarioId: string
  readonly onBack: () => void
}): JSX.Element {
  const [scenario, setScenario] = useState<DesignScenarioDetail | null>(null)
  const { settings } = useSettings()
  const resolvedTheme: 'light' | 'dark' =
    settings.theme === 'system'
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light'
      : settings.theme
  const [initialScene, setInitialScene] = useState<ExcalidrawInitialDataState | undefined>()
  const [notes, setNotes] = useState<DesignNotes>({ ...emptyDesignNotes })
  const [attempts, setAttempts] = useState<readonly DesignAttemptSummary[]>([])
  const [phase, setPhase] = useState<Phase>('design')
  const [selectedAttempt, setSelectedAttempt] = useState<DesignAttemptDetail | null>(null)
  const [drawer, setDrawer] = useState<Drawer>(null)
  const [draftLoaded, setDraftLoaded] = useState(false)
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const [loadError, setLoadError] = useState<string | null>(null)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [exporting, setExporting] = useState<string | null>(null)
  const [exportState, setExportState] = useState<string | null>(null)
  const [hasCanvasContent, setHasCanvasContent] = useState(false)

  const apiRef = useRef<ExcalidrawImperativeAPI | null>(null)
  const canvasWrapRef = useRef<HTMLDivElement>(null)
  const sceneJsonRef = useRef('')
  const notesRef = useRef<DesignNotes>({ ...emptyDesignNotes })
  const draftLoadedRef = useRef(false)
  const dirtyRef = useRef(false)
  const leavingRef = useRef(false)
  const saveTimer = useRef<number | null>(null)
  const lastInputKey = useRef<string | null>(null)

  useEffect(() => {
    let cancelled = false

    const load = async (): Promise<void> => {
      try {
        const [nextScenario, draft, nextAttempts] = await Promise.all([
          window.baseCase.design.getScenario(scenarioId),
          window.baseCase.design.getDraft(scenarioId),
          window.baseCase.design.listAttempts(scenarioId),
        ])

        if (cancelled) {
          return
        }

        setScenario(nextScenario)
        setInitialScene(parseScene(draft.sceneJson))
        sceneJsonRef.current = draft.sceneJson
        setNotes(draft.notes)
        notesRef.current = draft.notes
        setAttempts(nextAttempts)
        setHasCanvasContent(sceneHasContent(draft.sceneJson))
        draftLoadedRef.current = true
        setDraftLoaded(true)

        const latest = nextAttempts[0]

        if (latest) {
          const draftIsNewer =
            draft.updatedAt !== null &&
            new Date(draft.updatedAt).getTime() > new Date(latest.createdAt).getTime()

          if (!draftIsNewer) {
            const detail = await window.baseCase.design.getAttempt(latest.id)

            if (!cancelled) {
              setSelectedAttempt(detail)
              setPhase('review')
            }
          }
        }
      } catch (loadErrorValue: unknown) {
        if (!cancelled) {
          setLoadError(
            loadErrorValue instanceof Error ? loadErrorValue.message : String(loadErrorValue),
          )
        }
      }
    }

    void load()

    return () => {
      cancelled = true
    }
  }, [scenarioId])

  // Excalidraw's icon-only main menu ships without an accessible name. Label it
  // once the canvas mounts so keyboard and screen-reader users can identify it.
  useEffect(() => {
    const wrap = canvasWrapRef.current

    if (!wrap) {
      return
    }

    const labelMenu = (): void => {
      for (const trigger of wrap.querySelectorAll('.main-menu-trigger')) {
        if (!trigger.getAttribute('aria-label')) {
          trigger.setAttribute('aria-label', 'Excalidraw main menu')
        }
      }

      for (const reset of wrap.querySelectorAll('.reset-zoom-button')) {
        const text = reset.textContent?.replace(/\s+/g, ' ').trim() ?? ''
        const label = text === '' ? 'Reset zoom' : /reset/i.test(text) ? text : `${text} reset zoom`
        reset.setAttribute('aria-label', label)
      }
    }

    labelMenu()
    const observer = new MutationObserver(labelMenu)
    observer.observe(wrap, { childList: true, subtree: true })

    return () => observer.disconnect()
  }, [scenario?.id, phase])

  const persistDraft = useCallback(async (): Promise<void> => {
    if (!draftLoadedRef.current) {
      return
    }

    setSaveState('saving')

    try {
      await window.baseCase.design.saveDraft({
        scenarioId,
        sceneJson: sceneJsonRef.current,
        notes: notesRef.current,
      })
      dirtyRef.current = false
      setSaveState('saved')
    } catch {
      setSaveState('error')
    }
  }, [scenarioId])

  const scheduleSave = useCallback((): void => {
    if (!draftLoadedRef.current) {
      return
    }

    dirtyRef.current = true
    setSaveState('saving')

    if (saveTimer.current !== null) {
      window.clearTimeout(saveTimer.current)
    }

    saveTimer.current = window.setTimeout(() => {
      saveTimer.current = null
      void persistDraft()
    }, 800)
  }, [persistDraft])

  const leaveWorkspace = useCallback(async (): Promise<void> => {
    if (leavingRef.current) {
      return
    }

    leavingRef.current = true

    if (saveTimer.current !== null) {
      window.clearTimeout(saveTimer.current)
      saveTimer.current = null
    }

    if (draftLoadedRef.current) {
      // Await the save so reopening the scenario immediately cannot read a
      // stale draft from before the final canvas or notes edit.
      await persistDraft()
    }

    onBack()
  }, [onBack, persistDraft])

  useEffect(() => {
    return () => {
      if (saveTimer.current !== null) {
        window.clearTimeout(saveTimer.current)
        saveTimer.current = null
      }

      if (dirtyRef.current && draftLoadedRef.current) {
        dirtyRef.current = false
        void window.baseCase.design.saveDraft({
          scenarioId,
          sceneJson: sceneJsonRef.current,
          notes: notesRef.current,
        })
      }
    }
  }, [scenarioId])

  const changeNote = (value: string): void => {
    const next = { text: value }
    notesRef.current = next
    setNotes(next)
    scheduleSave()
  }

  const getSceneJson = useCallback(() => sceneJsonRef.current, [])

  const submit = async (): Promise<void> => {
    if (!scenario || submitting) {
      return
    }

    if (!hasCanvasContent) {
      setSubmitError('Draw at least one element on the canvas before submitting.')
      return
    }

    setSubmitting(true)
    setSubmitError(null)

    try {
      if (saveTimer.current !== null) {
        window.clearTimeout(saveTimer.current)
        saveTimer.current = null
      }

      await window.baseCase.design.saveDraft({
        scenarioId,
        sceneJson: sceneJsonRef.current,
        notes: notesRef.current,
      })

      const attempt = await window.baseCase.design.submit({
        scenarioId,
        sceneJson: sceneJsonRef.current,
        notes: notesRef.current,
      })

      dirtyRef.current = false
      setSaveState('saved')
      setAttempts((current) => [attempt, ...current])

      const detail = await window.baseCase.design.getAttempt(attempt.id)
      setSelectedAttempt(detail)
      setPhase('review')
      setDrawer(null)
    } catch (submitFailure: unknown) {
      setSubmitError(submitFailure instanceof Error ? submitFailure.message : String(submitFailure))
    } finally {
      setSubmitting(false)
    }
  }

  const openAttempt = async (attemptId: string): Promise<void> => {
    setLoadError(null)

    try {
      const detail = await window.baseCase.design.getAttempt(attemptId)
      setSelectedAttempt(detail)
      setPhase('review')
    } catch (attemptError: unknown) {
      setLoadError(attemptError instanceof Error ? attemptError.message : String(attemptError))
    }
  }

  const editAndResubmit = (): void => {
    setInitialScene(parseScene(sceneJsonRef.current))
    setPhase('design')
    setDrawer(null)
    setSubmitError(null)
  }

  const handleReviewSaved = (updated: DesignAttemptDetail): void => {
    setSelectedAttempt(updated)
    setAttempts((current) =>
      current.map((attempt) =>
        attempt.id === updated.id
          ? {
              ...attempt,
              aiReviewed: updated.aiReviewed,
              aiScore: updated.aiScore,
              updatedAt: updated.updatedAt,
            }
          : attempt,
      ),
    )
  }

  const exportAttempt = async (attemptId: string): Promise<void> => {
    setExporting(attemptId)
    setExportState(null)

    try {
      const attempt = await window.baseCase.design.getAttempt(attemptId)
      let pngDataUrl: string | undefined

      try {
        const scene = JSON.parse(attempt.sceneJson) as {
          elements?: ExportOptions['elements']
          appState?: ExportOptions['appState']
          files?: ExportOptions['files']
        }

        if (Array.isArray(scene.elements) && scene.elements.length > 0) {
          const blob = await exportToBlob({
            elements: scene.elements,
            appState: scene.appState ?? {},
            files: scene.files ?? {},
            mimeType: 'image/png',
          })
          pngDataUrl = await blobToDataUrl(blob)
        }
      } catch {
        // A malformed scene should not block the Markdown export.
      }

      const result = await window.baseCase.design.exportAttempt({ attemptId, pngDataUrl })
      setExportState(
        result.saved
          ? `Exported ${result.path ?? 'the attempt'}${result.pngPath ? ' with a PNG' : ''}.`
          : 'Export cancelled.',
      )
    } catch (exportError: unknown) {
      setExportState(exportError instanceof Error ? exportError.message : String(exportError))
    } finally {
      setExporting(null)
    }
  }

  if (loadError) {
    return (
      <div className="workspace-stack">
        <button type="button" className="text-button" onClick={() => void leaveWorkspace()}>
          ← Back to scenarios
        </button>
        <div className="callout callout-error" role="alert">
          <strong>Could not load the scenario.</strong>
          <p>{loadError}</p>
        </div>
      </div>
    )
  }

  if (!scenario || !draftLoaded) {
    return (
      <div className="workspace-stack">
        <p className="muted">Loading scenario…</p>
      </div>
    )
  }

  const saveLabel =
    saveState === 'saving'
      ? 'Saving…'
      : saveState === 'saved'
        ? 'Saved locally'
        : saveState === 'error'
          ? 'Save failed'
          : 'Autosave on'

  return (
    <div className="workspace-stack design-workspace">
      <div className="workspace-heading">
        <div className="workspace-heading-top">
          <button type="button" className="text-button" onClick={() => void leaveWorkspace()}>
            ← Back to scenarios
          </button>
          <div className="toolbar-actions">
            {phase === 'design' ? (
              <>
                <span className="muted save-indicator">{saveLabel}</span>
                <Button
                  size="sm"
                  variant={drawer === 'brief' ? 'secondary' : 'ghost'}
                  onClick={() => setDrawer((current) => (current === 'brief' ? null : 'brief'))}
                >
                  Brief
                </Button>
                <Button
                  size="sm"
                  variant={drawer === 'notes' ? 'secondary' : 'ghost'}
                  onClick={() => setDrawer((current) => (current === 'notes' ? null : 'notes'))}
                >
                  Notes
                </Button>
                <Button
                  size="sm"
                  variant={drawer === 'interviewer' ? 'secondary' : 'ghost'}
                  onClick={() =>
                    setDrawer((current) => (current === 'interviewer' ? null : 'interviewer'))
                  }
                >
                  Ask interviewer
                </Button>
                <Button
                  size="md"
                  variant="primary"
                  onClick={() => void submit()}
                  disabled={submitting || !hasCanvasContent}
                  title={
                    hasCanvasContent
                      ? 'Submit this attempt and unlock the review'
                      : 'Draw at least one element first'
                  }
                  data-testid="submit-design"
                >
                  {submitting ? 'Submitting…' : 'Submit design'}
                </Button>
              </>
            ) : (
              <>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={editAndResubmit}
                  data-testid="design-edit-resubmit"
                >
                  Edit & resubmit
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => selectedAttempt && void exportAttempt(selectedAttempt.id)}
                  disabled={!selectedAttempt || exporting !== null}
                  data-testid="export-design-attempt"
                >
                  {exporting ? 'Exporting…' : 'Export'}
                </Button>
              </>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2>{scenario.title}</h2>
            <p className="muted">
              <span className={difficultyClass(scenario.difficulty)}>{scenario.difficulty}</span>
              {' · '}
              {scenario.tags.join(', ')}
            </p>
          </div>

          {phase === 'review' ? (
            <label className="design-attempt-selector">
              <span className="muted small">Attempt</span>
              <select
                className="input"
                aria-label="Design attempt"
                value={selectedAttempt?.id ?? ''}
                onChange={(event) => void openAttempt(event.target.value)}
              >
                {attempts.map((attempt) => (
                  <option key={attempt.id} value={attempt.id}>
                    {new Date(attempt.createdAt).toLocaleString()}
                    {attempt.aiReviewed ? ` · AI ${attempt.aiScore ?? '—'} / 4` : ' · no AI review'}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
        </div>
      </div>

      {submitError ? (
        <div className="callout callout-error" role="alert" data-testid="design-submit-error">
          <p>{submitError}</p>
        </div>
      ) : null}

      {exportState ? (
        <p className="muted" data-testid="design-export-status">
          {exportState}
        </p>
      ) : null}

      {phase === 'design' ? (
        <>
          {attempts.length > 0 ? (
            <div className="callout">
              You are editing after a submission. Submitting again creates a new attempt; the
              previous attempts stay in the selector.
            </div>
          ) : null}

          <div className={`design-stage${drawer ? ' design-stage-drawer-open' : ''}`}>
            <section className="pane canvas-pane design-canvas-pane">
              <div className="pane-header">
                <span>Canvas</span>
                <span className="muted">
                  {hasCanvasContent
                    ? 'Excalidraw · autosaves locally'
                    : 'Draw your design to begin'}
                </span>
              </div>
              <div className="canvas-wrap design-canvas" ref={canvasWrapRef}>
                <Excalidraw
                  excalidrawAPI={(api) => {
                    apiRef.current = api
                  }}
                  theme={resolvedTheme}
                  initialData={initialScene}
                  onChange={(elements, appState, files) => {
                    if (!draftLoadedRef.current) {
                      return
                    }

                    setHasCanvasContent(elements.some((element) => !element.isDeleted))

                    // Excalidraw reuses the elements array while dragging and mutates
                    // the element objects in place, so reference equality misses the
                    // final size of a newly drawn shape. Hash the scene versions
                    // instead; cursor and selection updates leave them unchanged.
                    const inputKey = [
                      elements.length,
                      hashElementsVersion(elements),
                      appState.viewBackgroundColor,
                      appState.gridSize,
                      appState.gridStep,
                      appState.gridModeEnabled ? 1 : 0,
                      Object.keys(files).length,
                    ].join('|')

                    if (inputKey === lastInputKey.current) {
                      return
                    }

                    lastInputKey.current = inputKey

                    const sceneJson = serializeAsJSON(elements, appState, files, 'local')

                    if (sceneJson === sceneJsonRef.current) {
                      return
                    }

                    sceneJsonRef.current = sceneJson
                    scheduleSave()
                  }}
                />
              </div>
            </section>

            {drawer ? (
              <aside className="pane design-drawer" aria-label="Design assistant">
                {drawer === 'brief' ? (
                  <div className="design-drawer-inner">
                    <div className="design-drawer-heading">
                      <div>
                        <h3>Brief</h3>
                        <p className="muted small">
                          Keep the requirements and scale targets in view while you draw.
                        </p>
                      </div>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setDrawer(null)}
                        aria-label="Close brief"
                      >
                        Close
                      </Button>
                    </div>
                    <Markdown>{scenario.prompt}</Markdown>
                    <section className="design-requirements">
                      <h3>Functional</h3>
                      <ul>
                        {scenario.requirements.functional.map((item) => (
                          <li key={item}>{item}</li>
                        ))}
                      </ul>
                      <h3>Non-functional</h3>
                      <ul>
                        {scenario.requirements.nonFunctional.map((item) => (
                          <li key={item}>{item}</li>
                        ))}
                      </ul>
                      <h3>Scale</h3>
                      <p className="muted">{formatScale(scenario.scale)}</p>
                    </section>
                  </div>
                ) : drawer === 'notes' ? (
                  <div className="design-drawer-inner">
                    <div className="design-drawer-heading">
                      <div>
                        <h3>Notes</h3>
                        <p className="muted small">
                          Optional. Use this for assumptions, API details, or trade-offs that are
                          hard to draw.
                        </p>
                      </div>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setDrawer(null)}
                        aria-label="Close notes"
                      >
                        Close
                      </Button>
                    </div>
                    <label className="design-drawer-field">
                      <span>Assumptions and notes</span>
                      <textarea
                        className="design-note-input design-notes-textarea"
                        aria-label="Design notes"
                        value={notes.text}
                        placeholder="A couple of notes are enough. The canvas is the main design."
                        rows={16}
                        onChange={(event) => changeNote(event.target.value)}
                      />
                    </label>
                  </div>
                ) : (
                  <DesignInterviewer
                    scenarioId={scenarioId}
                    notes={notes}
                    getSceneJson={getSceneJson}
                    hasCanvasContent={hasCanvasContent}
                    onClose={() => setDrawer(null)}
                  />
                )}
              </aside>
            ) : null}
          </div>
        </>
      ) : selectedAttempt ? (
        <div className="design-review-grid">
          <div className="design-review-column">
            <section className="pane design-review-canvas">
              <div className="pane-header">
                <span>Submitted canvas</span>
                <span className="muted">
                  {new Date(selectedAttempt.createdAt).toLocaleString()}
                </span>
              </div>
              <DesignCanvasPreview sceneJson={selectedAttempt.sceneJson} />
            </section>

            <section className="pane design-review-notes">
              <div className="pane-header">
                <span>Notes</span>
              </div>
              <div className="design-review-notes-body">
                {selectedAttempt.notes.text.trim() ? (
                  <p className="design-review-note-text">{selectedAttempt.notes.text}</p>
                ) : (
                  <p className="muted small">No notes were added for this attempt.</p>
                )}
              </div>
            </section>
          </div>

          <div className="design-review-column">
            <DesignAiReview
              key={selectedAttempt.id}
              attempt={selectedAttempt}
              onSaved={handleReviewSaved}
            />

            <section className="pane design-reference-pane" aria-label="Reference design">
              <div className="pane-header">
                <span>Reference</span>
                <Badge tone="success">Unlocked</Badge>
              </div>
              <div className="design-reference-body">
                <section className="design-checklist">
                  <h3>Expected topics</h3>
                  <ul>
                    {scenario.checklist.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </section>

                <Markdown>{scenario.reference.markdown}</Markdown>

                {scenario.followUps.length > 0 ? (
                  <section className="statement-details">
                    <h3>Follow-ups</h3>
                    <ul>
                      {scenario.followUps.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  </section>
                ) : null}

                {scenario.commonMistakes.length > 0 ? (
                  <section className="statement-details">
                    <h3>Common mistakes</h3>
                    <ul>
                      {scenario.commonMistakes.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  </section>
                ) : null}
              </div>
            </section>
          </div>
        </div>
      ) : (
        <p className="muted">Loading attempt…</p>
      )}
    </div>
  )
}
