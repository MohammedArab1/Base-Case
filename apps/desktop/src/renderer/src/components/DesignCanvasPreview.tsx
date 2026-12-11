import { useEffect, useState } from 'react'
import type { JSX } from 'react'
import { exportToBlob } from '@excalidraw/excalidraw'

type ExportOptions = Parameters<typeof exportToBlob>[0]

interface SceneData {
  readonly elements?: ExportOptions['elements']
  readonly appState?: ExportOptions['appState']
  readonly files?: ExportOptions['files']
}

interface DesignCanvasPreviewProps {
  readonly sceneJson: string
}

export function DesignCanvasPreview({ sceneJson }: DesignCanvasPreviewProps): JSX.Element {
  const [url, setUrl] = useState<string | null>(null)
  const [empty, setEmpty] = useState(true)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let cancelled = false
    let objectUrl: string | null = null

    const build = async (): Promise<void> => {
      setUrl(null)
      setFailed(false)
      setEmpty(true)

      let scene: SceneData

      try {
        scene = JSON.parse(sceneJson || '{}') as SceneData
      } catch {
        setFailed(true)
        return
      }

      if (!Array.isArray(scene.elements) || scene.elements.length === 0) {
        return
      }

      setEmpty(false)

      try {
        const blob = await exportToBlob({
          elements: scene.elements,
          appState: scene.appState ?? {},
          files: scene.files ?? {},
          mimeType: 'image/png',
        })

        if (cancelled) {
          return
        }

        objectUrl = URL.createObjectURL(blob)
        setUrl(objectUrl)
      } catch {
        if (!cancelled) {
          setFailed(true)
        }
      }
    }

    void build()

    return () => {
      cancelled = true
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl)
      }
    }
  }, [sceneJson])

  return (
    <div className="design-canvas-preview" aria-label="Submitted canvas preview">
      {url ? (
        <img src={url} alt="The submitted system design canvas" />
      ) : failed ? (
        <p className="muted small">The canvas preview could not be rendered.</p>
      ) : empty ? (
        <p className="muted small">This attempt has no canvas elements.</p>
      ) : (
        <p className="muted small">Rendering the canvas…</p>
      )}
    </div>
  )
}
