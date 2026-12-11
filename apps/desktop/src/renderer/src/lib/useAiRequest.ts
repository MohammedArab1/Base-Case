import { useEffect, useRef, useState } from 'react'
import type {
  AiEvent,
  AiFeature,
  AiPreview,
  AiProviderStatus,
  AiRequest,
  AiStructuredResult,
} from '../../../shared/types'

export interface AiRequestPreview {
  readonly request: AiRequest
  readonly data: AiPreview
}

export interface UseAiRequestOptions {
  /** Cancels and clears the active request when this key changes. */
  readonly contextKey?: string
  readonly onDone?: (event: Extract<AiEvent, { type: 'done' }>) => void | Promise<void>
}

export interface UseAiRequestResult {
  readonly status: AiProviderStatus | null
  readonly preview: AiRequestPreview | null
  readonly loading: boolean
  readonly result: AiStructuredResult | null
  readonly rawText: string
  readonly warning: string | null
  readonly error: string | null
  readonly lastFeature: AiFeature | null
  readonly feedbackSent: boolean
  openPreview(request: AiRequest): Promise<void>
  start(request: AiRequest): Promise<void>
  sendPreview(): void
  cancel(): void
  dismissPreview(): void
  sendFeedback(reason: 'unhelpful' | 'leaky' | 'wrong'): Promise<void>
  clearError(): void
}

/**
 * Shared AI preview/run/cancel plumbing for the design workspace. The coding
 * inspector keeps its own component-local flow; this hook is intentionally
 * small so the design interviewer and review panel behave consistently.
 */
export function useAiRequest(options: UseAiRequestOptions = {}): UseAiRequestResult {
  const [status, setStatus] = useState<AiProviderStatus | null>(null)
  const [preview, setPreview] = useState<AiRequestPreview | null>(null)
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState<AiStructuredResult | null>(null)
  const [rawText, setRawText] = useState('')
  const [warning, setWarning] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [lastFeature, setLastFeature] = useState<AiFeature | null>(null)
  const [feedbackSent, setFeedbackSent] = useState(false)
  const activeRef = useRef<{ requestId: string; unsubscribe: () => void } | null>(null)
  const onDoneRef = useRef(options.onDone)
  onDoneRef.current = options.onDone
  const contextKey = options.contextKey

  useEffect(() => {
    let cancelled = false

    void window.baseCase.ai
      .getStatus()
      .then((nextStatus) => {
        if (!cancelled) {
          setStatus(nextStatus)
        }
      })
      .catch(() => undefined)

    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    return () => {
      const active = activeRef.current

      if (active) {
        if (active.requestId) {
          void window.baseCase.ai.cancel(active.requestId)
        }
        active.unsubscribe()
        activeRef.current = null
      }
    }
  }, [contextKey])

  const cleanup = (): void => {
    activeRef.current?.unsubscribe()
    activeRef.current = null
  }

  const openPreview = async (request: AiRequest): Promise<void> => {
    setError(null)
    setFeedbackSent(false)

    try {
      const data = await window.baseCase.ai.preview(request)
      setPreview({ request, data })
    } catch (previewError: unknown) {
      setError(previewError instanceof Error ? previewError.message : String(previewError))
    }
  }

  const start = async (request: AiRequest): Promise<void> => {
    setPreview(null)
    setLoading(true)
    setResult(null)
    setRawText('')
    setWarning(null)
    setError(null)
    setFeedbackSent(false)
    setLastFeature(request.feature)

    let expectedId: string | null = null
    const pending: AiEvent[] = []

    const handle = (event: AiEvent): void => {
      if (event.type === 'chunk') {
        setRawText((current) => current + event.text)
        return
      }

      if (event.type === 'done') {
        setLoading(false)
        setRawText(event.text)
        setResult(event.result ?? null)
        setWarning(event.warning ?? null)
        cleanup()
        void onDoneRef.current?.(event)
        return
      }

      setLoading(false)
      setRawText('')
      setError(event.code === 'cancelled' ? 'Request cancelled.' : event.message)
      cleanup()
    }

    const unsubscribe = window.baseCase.ai.onEvent((event) => {
      if (expectedId === null) {
        pending.push(event)
        return
      }

      if (event.requestId === expectedId) {
        handle(event)
      }
    })

    activeRef.current = { requestId: '', unsubscribe }

    try {
      const response = await window.baseCase.ai.run(request)
      expectedId = response.requestId
      activeRef.current = { requestId: response.requestId, unsubscribe }

      for (const event of pending) {
        if (event.requestId === response.requestId) {
          handle(event)
        }
      }
      pending.length = 0
    } catch (runError: unknown) {
      setLoading(false)
      setRawText('')
      setError(runError instanceof Error ? runError.message : String(runError))
      cleanup()
    }
  }

  const cancel = (): void => {
    const active = activeRef.current

    if (active?.requestId) {
      void window.baseCase.ai.cancel(active.requestId)
    }
  }

  const sendPreview = (): void => {
    if (preview) {
      void start(preview.request)
    }
  }

  const sendFeedback = async (reason: 'unhelpful' | 'leaky' | 'wrong'): Promise<void> => {
    if (!lastFeature) {
      return
    }

    try {
      await window.baseCase.ai.feedback({ feature: lastFeature, reason })
      setFeedbackSent(true)
    } catch (feedbackError: unknown) {
      setError(feedbackError instanceof Error ? feedbackError.message : String(feedbackError))
    }
  }

  return {
    status,
    preview,
    loading,
    result,
    rawText,
    warning,
    error,
    lastFeature,
    feedbackSent,
    openPreview,
    start,
    sendPreview,
    cancel,
    dismissPreview: () => setPreview(null),
    sendFeedback,
    clearError: () => setError(null),
  }
}
