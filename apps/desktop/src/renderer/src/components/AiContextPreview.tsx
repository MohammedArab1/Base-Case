import { useState } from 'react'
import type { JSX } from 'react'
import type { AiProviderStatus } from '../../../shared/types'
import type { AiRequestPreview } from '../lib/useAiRequest'
import { Badge } from '../ui/Badge'

interface AiContextPreviewProps {
  readonly preview: AiRequestPreview | null
  readonly status: AiProviderStatus | null
  readonly sendBlocked: boolean
  readonly onCancel: () => void
  readonly onSend: () => void
}

export function AiContextPreview({
  preview,
  status,
  sendBlocked,
  onCancel,
  onSend,
}: AiContextPreviewProps): JSX.Element | null {
  const [copied, setCopied] = useState(false)

  if (!preview) {
    return null
  }

  const copyContext = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(preview.data.text)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    } catch {
      // Clipboard access is optional; the preview remains selectable.
    }
  }

  return (
    <div className="modal-backdrop">
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ai-preview-title"
        data-testid="ai-preview"
      >
        <h2 id="ai-preview-title">AI context preview</h2>
        <p className="muted">
          This is exactly what would be sent to the configured provider. The reference design and
          expected-topics checklist are never included.
        </p>

        <p className="muted small" data-testid="ai-preview-target">
          Provider: {status?.type ?? 'none'} · Model: {status?.model || '—'}
          {status?.type === 'openai-compatible'
            ? ` · Endpoint: ${status.baseUrl || 'not set'}`
            : ''}
        </p>

        {status?.type === 'openai-compatible' ? (
          <p className="muted small">
            With a cloud provider, this context leaves your machine. Use a local endpoint such as
            Ollama or LM Studio to keep it on your network.
          </p>
        ) : null}

        <div className="flex flex-wrap gap-2">
          <Badge tone="accent">
            ~{preview.data.estimatedTokens} / {preview.data.budgetTokens} input tokens
          </Badge>
          <Badge>max {preview.data.maxOutputTokens} output tokens</Badge>
          <Badge>{Math.ceil(preview.data.text.length / 1024)} KB</Badge>
          {preview.data.redactions > 0 ? (
            <Badge tone="danger">{preview.data.redactions} secrets redacted</Badge>
          ) : null}
        </div>

        {preview.data.droppedSections.length > 0 ? (
          <p className="muted small">
            Dropped to fit the context window: {preview.data.droppedSections.join(', ')}.
          </p>
        ) : null}

        <pre className="ai-preview">{preview.data.text}</pre>

        <div className="modal-actions">
          <button type="button" className="btn btn-secondary" onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className="btn btn-secondary" onClick={() => void copyContext()}>
            {copied ? 'Copied' : 'Copy context'}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={onSend}
            disabled={sendBlocked}
            data-testid="ai-send"
          >
            Send to provider
          </button>
        </div>

        {sendBlocked ? (
          <p className="muted small">
            AI is off or this feature is disabled. Enable it in Settings before sending.
          </p>
        ) : null}
      </div>
    </div>
  )
}
