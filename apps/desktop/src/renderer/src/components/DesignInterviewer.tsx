import { useRef, useState } from 'react'
import type { JSX } from 'react'
import type { AiConversationTurn, AiEvent, AiRequest, DesignNotes } from '../../../shared/types'
import { useAiRequest } from '../lib/useAiRequest'
import { useSettings } from '../settings'
import { AiContextPreview } from './AiContextPreview'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'

interface DesignInterviewerProps {
  readonly scenarioId: string
  readonly notes: DesignNotes
  readonly getSceneJson: () => string
  readonly hasCanvasContent: boolean
  readonly onClose: () => void
}

export function DesignInterviewer({
  scenarioId,
  notes,
  getSceneJson,
  hasCanvasContent,
  onClose,
}: DesignInterviewerProps): JSX.Element {
  const { settings } = useSettings()
  const [question, setQuestion] = useState('')
  const [history, setHistory] = useState<readonly AiConversationTurn[]>([])
  const lastQuestionRef = useRef('')

  const handleDone = (event: Extract<AiEvent, { type: 'done' }>): void => {
    const followUpQuestion =
      event.result && 'question' in event.result && typeof event.result.question === 'string'
        ? event.result.question
        : null

    if (!followUpQuestion) {
      return
    }

    const answer = lastQuestionRef.current
    setHistory((current) => [
      ...current,
      ...(answer ? [{ role: 'user' as const, content: answer }] : []),
      { role: 'assistant' as const, content: followUpQuestion },
    ])
    setQuestion('')
  }

  const ai = useAiRequest({ contextKey: scenarioId, onDone: handleDone })
  const followUpEnabled = Boolean(
    settings.aiEnabled && ai.status?.enabled && settings.aiFeatures.followUp,
  )
  const canAsk = followUpEnabled && hasCanvasContent && !ai.loading
  const providerLabel = ai.status
    ? ai.status.enabled
      ? ai.status.model || ai.status.type
      : 'not configured'
    : 'checking…'

  const ask = async (): Promise<void> => {
    if (!canAsk) {
      return
    }

    const trimmed = question.trim()
    const request: AiRequest = {
      feature: 'followUp',
      design: {
        scenarioId,
        sceneJson: getSceneJson(),
        notes,
        ...(trimmed ? { question: trimmed } : {}),
        ...(history.length > 0 ? { history } : {}),
      },
    }

    lastQuestionRef.current = trimmed
    await ai.openPreview(request)
  }

  return (
    <div className="design-drawer-inner" data-testid="design-interviewer">
      <div className="design-drawer-heading">
        <div>
          <h3>Interviewer</h3>
          <p className="muted small">
            One focused follow-up at a time, grounded in what is on the canvas.
          </p>
        </div>
        <Button size="sm" variant="ghost" onClick={onClose} aria-label="Close interviewer">
          Close
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <Badge>Experimental</Badge>
        <Badge tone={ai.status?.enabled ? 'success' : 'neutral'}>{providerLabel}</Badge>
      </div>

      {!settings.aiEnabled ? (
        <div className="callout">AI is turned off. Enable it in Settings to ask follow-ups.</div>
      ) : ai.status && !ai.status.enabled ? (
        <div className="callout">Configure an AI provider in Settings to ask follow-ups.</div>
      ) : !hasCanvasContent ? (
        <div className="callout">Draw at least one element on the canvas first.</div>
      ) : null}

      {history.length > 0 ? (
        <div className="design-interview-history" aria-live="polite">
          {history.map((turn, index) => (
            <div
              key={`${turn.role}-${index}`}
              className={`design-interview-turn design-interview-turn-${turn.role}`}
            >
              <span>{turn.role === 'user' ? 'You' : 'Interviewer'}</span>
              <p>{turn.content}</p>
            </div>
          ))}
        </div>
      ) : (
        <p className="muted small">
          Ask for a follow-up when you want the interviewer to probe a decision.
        </p>
      )}

      {ai.error ? (
        <div className="callout callout-error" role="alert" data-testid="design-interviewer-error">
          {ai.error}
        </div>
      ) : null}

      {ai.warning ? <div className="callout">{ai.warning}</div> : null}

      {!ai.result && !ai.loading && ai.rawText ? (
        <div className="callout">
          <strong>The AI response could not be parsed.</strong>
          <p className="small">{ai.rawText}</p>
        </div>
      ) : null}

      <label className="design-drawer-field">
        <span>Your answer or question (optional)</span>
        <textarea
          className="design-note-input"
          rows={3}
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          placeholder="Answer the last question, or ask your own."
          disabled={ai.loading}
        />
      </label>

      <div className="design-drawer-actions">
        {ai.loading ? (
          <>
            <span className="muted small">Waiting for the provider…</span>
            <Button size="sm" variant="ghost" onClick={ai.cancel}>
              Cancel
            </Button>
          </>
        ) : (
          <Button
            size="sm"
            variant="primary"
            onClick={() => void ask()}
            disabled={!canAsk}
            data-testid="design-ask-interviewer"
          >
            Ask follow-up
          </Button>
        )}
      </div>

      <AiContextPreview
        preview={ai.preview}
        status={ai.status}
        sendBlocked={!canAsk}
        onCancel={ai.dismissPreview}
        onSend={ai.sendPreview}
      />
    </div>
  )
}
