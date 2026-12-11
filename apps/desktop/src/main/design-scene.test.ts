import { describe, expect, it } from 'vitest'
import { hasDesignSceneContent, renderDesignSceneText, summarizeDesignScene } from './design-scene'

function scene(elements: readonly Record<string, unknown>[]): string {
  return JSON.stringify({
    type: 'excalidraw',
    version: 2,
    elements,
    appState: {},
    files: {},
  })
}

function rectangle(
  id: string,
  x: number,
  y: number,
  width = 120,
  height = 60,
): Record<string, unknown> {
  return { id, type: 'rectangle', x, y, width, height }
}

function text(
  id: string,
  value: string,
  containerId: string | null,
  x = 0,
  y = 0,
): Record<string, unknown> {
  return { id, type: 'text', x, y, width: 100, height: 20, text: value, containerId }
}

describe('summarizeDesignScene', () => {
  it('extracts labelled nodes and bound arrows', () => {
    const summary = summarizeDesignScene(
      scene([
        rectangle('client', 0, 0),
        text('client-label', 'Client', 'client'),
        rectangle('api', 240, 0, 160, 60),
        text('api-label', 'API Gateway', 'api'),
        {
          id: 'request',
          type: 'arrow',
          x: 120,
          y: 30,
          width: 120,
          height: 0,
          points: [
            [0, 0],
            [120, 0],
          ],
          startBinding: { elementId: 'client' },
          endBinding: { elementId: 'api' },
        },
      ]),
    )

    expect(summary.nodes).toEqual([
      expect.objectContaining({ id: 'client', label: 'Client' }),
      expect.objectContaining({ id: 'api', label: 'API Gateway' }),
    ])
    expect(summary.edges).toEqual([
      expect.objectContaining({ from: 'client', to: 'api', inferred: false }),
    ])
    expect(renderDesignSceneText(summary)).toContain('client')
    expect(renderDesignSceneText(summary)).toContain('API Gateway')
  })

  it('infers unbound arrow endpoints from geometry', () => {
    const summary = summarizeDesignScene(
      scene([
        rectangle('left', 0, 0),
        text('left-label', 'Client', 'left'),
        rectangle('right', 260, 0),
        text('right-label', 'API', 'right'),
        {
          id: 'line',
          type: 'arrow',
          x: 120,
          y: 30,
          width: 140,
          height: 0,
          points: [
            [0, 0],
            [140, 0],
          ],
          startBinding: null,
          endBinding: null,
        },
      ]),
    )

    expect(summary.edges).toEqual([
      expect.objectContaining({ from: 'left', to: 'right', inferred: true }),
    ])
  })

  it('includes floating text and groups, and excludes deleted elements', () => {
    const summary = summarizeDesignScene(
      scene([
        { id: 'deleted', type: 'rectangle', x: 0, y: 0, width: 100, height: 100, isDeleted: true },
        {
          id: 'frame',
          type: 'frame',
          x: 0,
          y: 0,
          width: 400,
          height: 300,
          name: 'Write path',
        },
        { ...rectangle('api', 20, 20), frameId: 'frame' },
        text('api-label', 'API', 'api'),
        text('note', 'Analytics is eventually consistent.', null),
        { ...rectangle('cache', 260, 20), groupIds: ['group-1'] },
        text('cache-label', 'Cache', 'cache'),
      ]),
    )

    expect(summary.nodes.map((node) => node.id)).not.toContain('deleted')
    expect(summary.groups).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ label: 'Write path', members: ['API'] }),
        expect.objectContaining({ label: 'Group 2', members: ['Cache'] }),
      ]),
    )
    expect(summary.freeText).toContain('Analytics is eventually consistent.')
  })

  it('returns an empty summary for invalid or empty scenes', () => {
    expect(summarizeDesignScene('')).toEqual({
      nodes: [],
      edges: [],
      groups: [],
      freeText: [],
      truncated: false,
    })
    expect(summarizeDesignScene('not json')).toEqual({
      nodes: [],
      edges: [],
      groups: [],
      freeText: [],
      truncated: false,
    })
    expect(renderDesignSceneText(summarizeDesignScene(''))).toContain('canvas is empty')
  })

  it('truncates large scenes', () => {
    const summary = summarizeDesignScene(
      scene(Array.from({ length: 30 }, (_, index) => rectangle(`node-${index}`, index * 150, 0))),
      { maxNodes: 5 },
    )

    expect(summary.nodes).toHaveLength(5)
    expect(summary.truncated).toBe(true)
    expect(renderDesignSceneText(summary)).toContain('scene summary truncated')
  })
})

describe('hasDesignSceneContent', () => {
  it('ignores deleted elements', () => {
    expect(hasDesignSceneContent(scene([]))).toBe(false)
    expect(
      hasDesignSceneContent(
        scene([
          { id: 'deleted', type: 'rectangle', x: 0, y: 0, width: 1, height: 1, isDeleted: true },
        ]),
      ),
    ).toBe(false)
    expect(hasDesignSceneContent(scene([rectangle('box', 0, 0)]))).toBe(true)
  })
})
