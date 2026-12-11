import { useRef, useState } from 'react'
import type { JSX } from 'react'
import type {
  AiDesignReviewResult,
  AiEvent,
  AiProviderStatus,
  AiRequest,
  DesignAttemptDetail,
  StoredDesignReview,
} from '../../../shared/types'
import { useAiRequest } from '../lib/useAiRequest'
import { useSettings } from '../settings'
import { AiContextPreview } from './AiContextPreview'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'

interface DesignAiReviewProps {
  readonly attempt: DesignAttemptDetail
  readonly onSaved: (attempt: DesignAttemptDetail) => void
}

function verdictTone(verdict: AiDesignReviewResult['verdict']): 'success' | 'accent' | 'danger' {
  if (verdict === 'strong') {
    return 'success'
  }

  if (verdict === 'needs-work') {
    return 'danger'
  }

  return 'accent'
}

function StoredReviewSummary({ review }: { readonly review: StoredDesignReview }): JSX.Element {
  return (
    <div className="design-ai-stored-meta">
      <span>
        {review.providerType} · {review.model || 'unknown model'}
      </span>
      <span>{new Date(review.createdAt).toLocaleString()}</span>
    </div>
  )
}

function ReviewResult({ review }: { readonly review: AiDesignReviewResult }): JSX.Element {
  return (
    <div className="design-ai-result" data-testid="design-ai-review-result">
      <div className="design-ai-verdict">
        <Badge tone={verdictTone(review.verdict)}>{review.verdict}</Badge>
        <p>{review.summary}</p>
      </div>

      <div className="design-ai-dimensions">
        {review.dimensions.map((dimension) => (
          <section key={dimension.name} className="design-ai-dimension">
            <div className="design-ai-dimension-heading">
              <h4>{dimension.name}</h4>
              <Badge tone={dimension.score >= 3 ? 'success' : 'neutral'}>
                AI estimate {dimension.score} / 4
              </Badge>
            </div>
            <p>{dimension.evidence}</p>
            <p className="muted small">
              <strong>Next step:</strong> {dimension.nextStep}
            </p>
          </section>
        ))}
      </div>

      {review.strengths.length > 0 ? (
        <section>
          <h4>Strengths</h4>
          <ul>
            {review.strengths.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </section>
      ) : null}

      {review.gaps.length > 0 ? (
        <section>
          <h4>Gaps</h4>
          <ul>
            {review.gaps.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </section>
      ) : null}

      {review.followUpQuestions.length > 0 ? (
        <section>
          <h4>Follow-up questions</h4>
          <ul>
            {review.followUpQuestions.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  )
}

export function DesignAiReview({ attempt, onSaved }: DesignAiReviewProps): JSX.Element {
  const { settings } = useSettings()
  const [saveError, setSaveError] = useState<string | null>(null)
  const statusRef = useRef<AiProviderStatus | null>(null)

  const handleDone = async (event: Extract<AiEvent, { type: 'done' }>): Promise<void> => {
    const status = statusRef.current
    const result =
      event.result && 'verdict' in event.result && 'dimensions' in event.result
        ? (event.result as AiDesignReviewResult)
        : undefined
    const stored: StoredDesignReview = {
      ...(result ? { review: result } : {}),
      rawText: event.text,
      ...(event.warning ? { warning: event.warning } : {}),
      providerType: status?.type ?? 'none',
      model: status?.model ?? '',
      createdAt: new Date().toISOString(),
    }

    try {
      const updated = await window.baseCase.design.saveReview({
        attemptId: attempt.id,
        review: stored,
      })
      setSaveError(null)
      onSaved(updated)
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : String(error))
    }
  }

  const ai = useAiRequest({ contextKey: attempt.id, onDone: handleDone })
  statusRef.current = ai.status
  const reviewEnabled = Boolean(
    settings.aiEnabled && ai.status?.enabled && settings.aiFeatures.designNotes,
  )
  const sendBlocked = !reviewEnabled
  const stored = attempt.aiReview

  const requestReview = async (): Promise<void> => {
    const request: AiRequest = {
      feature: 'designNotes',
      design: {
        scenarioId: attempt.scenarioId,
        sceneJson: attempt.sceneJson,
        notes: attempt.notes,
      },
    }

    await ai.openPreview(request)
  }

  return (
    <section className="pane design-ai-review" aria-label="AI review">
      <div className="pane-header">
        <span>AI review</span>
        <Badge>Experimental</Badge>
      </div>

      <div className="design-ai-review-body">
        {stored?.review ? (
          <>
            <StoredReviewSummary review={stored} />
            <ReviewResult review={stored.review} />
            <div className="design-ai-review-actions">
              <Button
                size="sm"
                variant="secondary"
                onClick={() => void requestReview()}
                disabled={!reviewEnabled || ai.loading}
                data-testid="design-ai-review-regenerate"
              >
                {ai.loading ? 'Reviewing…' : 'Regenerate AI review'}
              </Button>
            </div>
          </>
        ) : stored ? (
          <>
            <StoredReviewSummary review={stored} />
            <div className="callout">
              <strong>The AI response could not be parsed into a review.</strong>
              {stored.warning ? <p className="small">{stored.warning}</p> : null}
              <p className="small">{stored.rawText}</p>
            </div>
            <div className="design-ai-review-actions">
              <Button
                size="sm"
                variant="secondary"
                onClick={() => void requestReview()}
                disabled={!reviewEnabled || ai.loading}
              >
                {ai.loading ? 'Reviewing…' : 'Try again'}
              </Button>
            </div>
          </>
        ) : (
          <>
            <p className="muted small">
              Get an evidence-based review of the canvas and notes. The reference design and
              expected-topics checklist are never sent.
            </p>

            {!settings.aiEnabled ? (
              <div className="callout">
                AI is turned off. The reference design is still available.
              </div>
            ) : ai.status && !ai.status.enabled ? (
              <div className="callout">
                Configure an AI provider in Settings to request a review. The reference design is
                still available.
              </div>
            ) : null}

            <div className="design-ai-review-actions">
              <Button
                size="sm"
                variant="primary"
                onClick={() => void requestReview()}
                disabled={!reviewEnabled || ai.loading}
                data-testid="design-ai-review-start"
              >
                {ai.loading ? 'Reviewing…' : 'Get AI review'}
              </Button>
              {ai.loading ? (
                <Button size="sm" variant="ghost" onClick={ai.cancel}>
                  Cancel
                </Button>
              ) : null}
            </div>
          </>
        )}

        {ai.error ? (
          <div className="callout callout-error" role="alert" data-testid="design-ai-review-error">
            {ai.error}
          </div>
        ) : null}

        {saveError ? (
          <div className="callout callout-error" role="alert">
            The review was generated but could not be saved: {saveError}
          </div>
        ) : null}

        {ai.warning ? <div className="callout">{ai.warning}</div> : null}

        {ai.loading && ai.rawText ? (
          <pre className="design-ai-stream" aria-live="polite">
            {ai.rawText}
          </pre>
        ) : null}
      </div>

      <AiContextPreview
        preview={ai.preview}
        status={ai.status}
        sendBlocked={sendBlocked}
        onCancel={ai.dismissPreview}
        onSend={ai.sendPreview}
      />
    </section>
  )
}
