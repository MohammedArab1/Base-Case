/**
 * Deterministic Excalidraw scene-to-text adapter.
 *
 * The AI never receives raw Excalidraw JSON. This module extracts the parts a
 * reviewer can reason about: labelled nodes, arrows, groups/frames, and free
 * text. It deliberately has no dependency on the Excalidraw runtime so it can
 * run in the Electron main process and in unit tests.
 */

export interface DesignSceneNode {
  readonly id: string
  readonly kind: string
  readonly label: string
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
  readonly frameId: string | null
  readonly groupIds: readonly string[]
}

export interface DesignSceneEdge {
  readonly id: string
  readonly from: string
  readonly to: string
  readonly label: string
  /** True when at least one endpoint was inferred from geometry. */
  readonly inferred: boolean
}

export interface DesignSceneGroup {
  readonly id: string
  readonly label: string
  readonly members: readonly string[]
}

export interface DesignSceneSummary {
  readonly nodes: readonly DesignSceneNode[]
  readonly edges: readonly DesignSceneEdge[]
  readonly groups: readonly DesignSceneGroup[]
  readonly freeText: readonly string[]
  readonly truncated: boolean
}

interface SceneElement {
  readonly id: string
  readonly type: string
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
  readonly isDeleted?: boolean
  readonly text?: string
  readonly containerId?: string | null
  readonly startBinding?: { readonly elementId?: string } | null
  readonly endBinding?: { readonly elementId?: string } | null
  readonly points?: readonly (readonly [number, number])[]
  readonly groupIds?: readonly string[]
  readonly frameId?: string | null
  readonly name?: string | null
}

export interface DesignSceneLimits {
  readonly maxNodes?: number
  readonly maxEdges?: number
  readonly maxGroups?: number
  readonly maxFreeText?: number
  readonly maxLabelChars?: number
}

const defaults: Required<DesignSceneLimits> = {
  maxNodes: 80,
  maxEdges: 120,
  maxGroups: 20,
  maxFreeText: 40,
  maxLabelChars: 240,
}

const nodeTypes = new Set(['rectangle', 'ellipse', 'diamond', 'image'])
const edgeTypes = new Set(['arrow', 'line'])
const frameTypes = new Set(['frame', 'magicframe'])

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function finiteNumber(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function stringValue(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function parseSceneElements(sceneJson: string): SceneElement[] {
  if (!sceneJson.trim()) {
    return []
  }

  let parsed: unknown

  try {
    parsed = JSON.parse(sceneJson)
  } catch {
    return []
  }

  const rows: unknown[] = Array.isArray(parsed)
    ? parsed
    : isRecord(parsed) && Array.isArray(parsed.elements)
      ? parsed.elements
      : []

  return rows.flatMap((row) => {
    if (!isRecord(row) || typeof row.id !== 'string' || typeof row.type !== 'string') {
      return []
    }

    const startBinding = isRecord(row.startBinding)
      ? { elementId: stringValue(row.startBinding.elementId) }
      : null
    const endBinding = isRecord(row.endBinding)
      ? { elementId: stringValue(row.endBinding.elementId) }
      : null
    const points = Array.isArray(row.points)
      ? row.points.flatMap((point) => {
          if (!Array.isArray(point) || point.length < 2) {
            return []
          }

          const x = finiteNumber(point[0])
          const y = finiteNumber(point[1])
          return [[x, y] as const]
        })
      : undefined
    const groupIds = Array.isArray(row.groupIds)
      ? row.groupIds.filter((value): value is string => typeof value === 'string')
      : undefined

    return [
      {
        id: row.id,
        type: row.type,
        x: finiteNumber(row.x),
        y: finiteNumber(row.y),
        width: finiteNumber(row.width),
        height: finiteNumber(row.height),
        isDeleted: row.isDeleted === true,
        text: typeof row.text === 'string' ? row.text : undefined,
        containerId: typeof row.containerId === 'string' ? row.containerId : null,
        startBinding,
        endBinding,
        points,
        groupIds,
        frameId: typeof row.frameId === 'string' ? row.frameId : null,
        name: typeof row.name === 'string' ? row.name : null,
      },
    ]
  })
}

function normalizeLabel(value: string, maxChars: number): string {
  const collapsed = value.replace(/\s+/g, ' ').trim()
  return collapsed.length <= maxChars ? collapsed : `${collapsed.slice(0, maxChars)}…`
}

function distanceToRect(
  point: readonly [number, number],
  rect: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
): number {
  const [x, y] = point
  const left = Math.min(rect.x, rect.x + rect.width)
  const right = Math.max(rect.x, rect.x + rect.width)
  const top = Math.min(rect.y, rect.y + rect.height)
  const bottom = Math.max(rect.y, rect.y + rect.height)
  const dx = x < left ? left - x : x > right ? x - right : 0
  const dy = y < top ? top - y : y > bottom ? y - bottom : 0
  return Math.hypot(dx, dy)
}

function nearestNode(
  point: readonly [number, number],
  nodes: readonly DesignSceneNode[],
  threshold = 48,
): string | null {
  let best: { id: string; distance: number } | null = null

  for (const node of nodes) {
    const distance = distanceToRect(point, node)

    if (distance <= threshold && (!best || distance < best.distance)) {
      best = { id: node.id, distance }
    }
  }

  return best?.id ?? null
}

function arrowEndpoints(element: SceneElement): {
  readonly start: readonly [number, number]
  readonly end: readonly [number, number]
} | null {
  const points = element.points

  if (!points || points.length < 2) {
    return null
  }

  const first = points[0]
  const last = points[points.length - 1]

  if (!first || !last) {
    return null
  }

  return {
    start: [element.x + first[0], element.y + first[1]],
    end: [element.x + last[0], element.y + last[1]],
  }
}

export function summarizeDesignScene(
  sceneJson: string,
  limits: DesignSceneLimits = {},
): DesignSceneSummary {
  const options = { ...defaults, ...limits }
  const elements = parseSceneElements(sceneJson).filter((element) => !element.isDeleted)
  const textByContainer = new Map<string, string>()

  for (const element of elements) {
    if (element.type !== 'text' || !element.containerId) {
      continue
    }

    const value = normalizeLabel(element.text ?? '', options.maxLabelChars)

    if (value) {
      textByContainer.set(element.containerId, value)
    }
  }

  const nodeCandidates = elements.filter((element) => nodeTypes.has(element.type))
  const allNodes = nodeCandidates.map((element) => ({
    id: element.id,
    kind: element.type,
    label:
      textByContainer.get(element.id) ||
      (element.type === 'image' ? '(image)' : `(unlabeled ${element.type})`),
    x: element.x,
    y: element.y,
    width: element.width,
    height: element.height,
    frameId: element.frameId ?? null,
    groupIds: element.groupIds ?? [],
  }))
  const nodes = allNodes.slice(0, options.maxNodes)
  const nodeIds = new Set(nodes.map((node) => node.id))
  const nodeById = new Map(nodes.map((node) => [node.id, node]))
  let truncated = allNodes.length > nodes.length

  const edges: DesignSceneEdge[] = []

  for (const element of elements) {
    if (!edgeTypes.has(element.type)) {
      continue
    }

    const endpoints = arrowEndpoints(element)
    const boundStart = element.startBinding?.elementId
    const boundEnd = element.endBinding?.elementId
    const startId =
      boundStart && nodeIds.has(boundStart)
        ? boundStart
        : endpoints
          ? nearestNode(endpoints.start, nodes)
          : null
    const endId =
      boundEnd && nodeIds.has(boundEnd)
        ? boundEnd
        : endpoints
          ? nearestNode(endpoints.end, nodes)
          : null

    if (!startId || !endId || startId === endId) {
      continue
    }

    edges.push({
      id: element.id,
      from: startId,
      to: endId,
      label: textByContainer.get(element.id) ?? '',
      inferred: !boundStart || !boundEnd || !nodeById.has(boundStart) || !nodeById.has(boundEnd),
    })

    if (edges.length >= options.maxEdges) {
      truncated = true
      break
    }
  }

  const groups: DesignSceneGroup[] = []

  for (const element of elements) {
    if (!frameTypes.has(element.type)) {
      continue
    }

    const members = nodes
      .filter((node) => node.frameId === element.id)
      .map((node) => node.label)
      .filter(Boolean)

    if (members.length === 0) {
      continue
    }

    groups.push({
      id: element.id,
      label: normalizeLabel(element.name || 'Frame', options.maxLabelChars),
      members,
    })

    if (groups.length >= options.maxGroups) {
      truncated = true
      break
    }
  }

  const grouped = new Set(groups.map((group) => group.id))

  for (const groupId of new Set(
    elements.flatMap((element) => (element.groupIds ?? []).filter((id) => !grouped.has(id))),
  )) {
    const members = nodes
      .filter((node) => node.groupIds.includes(groupId))
      .map((node) => node.label)
      .filter(Boolean)

    if (members.length === 0) {
      continue
    }

    groups.push({ id: groupId, label: `Group ${groups.length + 1}`, members })

    if (groups.length >= options.maxGroups) {
      truncated = true
      break
    }
  }

  const allFreeText = elements
    .filter(
      (element) => element.type === 'text' && !element.containerId && Boolean(element.text?.trim()),
    )
    .map((element) => normalizeLabel(element.text ?? '', options.maxLabelChars))
    .filter(Boolean)
  const freeText = [...new Set(allFreeText)].slice(0, options.maxFreeText)

  if (allFreeText.length > freeText.length) {
    truncated = true
  }

  return { nodes, edges, groups, freeText, truncated }
}

export function renderDesignSceneText(summary: DesignSceneSummary): string {
  if (
    summary.nodes.length === 0 &&
    summary.edges.length === 0 &&
    summary.groups.length === 0 &&
    summary.freeText.length === 0
  ) {
    return 'The canvas is empty. The learner has not drawn any elements yet.'
  }

  const lines: string[] = []
  const labels = new Map(summary.nodes.map((node) => [node.id, node.label]))
  const groupLabels = new Map(summary.groups.map((group) => [group.id, group.label]))

  if (summary.nodes.length > 0) {
    lines.push('Nodes:')

    for (const node of summary.nodes) {
      const group =
        node.frameId !== null
          ? `, frame "${groupLabels.get(node.frameId) ?? node.frameId}"`
          : node.groupIds.length > 0
            ? `, group "${groupLabels.get(node.groupIds[0] ?? '') ?? node.groupIds[0]}"`
            : ''
      lines.push(`- ${node.id}: ${node.kind} "${node.label}"${group}`)
    }
  }

  if (summary.edges.length > 0) {
    lines.push('', 'Edges:')

    for (const edge of summary.edges) {
      const from = labels.get(edge.from) ?? edge.from
      const to = labels.get(edge.to) ?? edge.to
      const label = edge.label ? `, label "${edge.label}"` : ''
      const inferred = edge.inferred ? ' (inferred from geometry)' : ''
      lines.push(`- ${edge.from} "${from}" -> ${edge.to} "${to}"${label}${inferred}`)
    }
  }

  if (summary.groups.length > 0) {
    lines.push('', 'Groups / frames:')

    for (const group of summary.groups) {
      lines.push(`- ${group.label}: ${group.members.join(', ')}`)
    }
  }

  if (summary.freeText.length > 0) {
    lines.push('', 'Free text:')

    for (const text of summary.freeText) {
      lines.push(`- "${text}"`)
    }
  }

  if (summary.truncated) {
    lines.push('', '… [scene summary truncated to fit the context budget]')
  }

  return lines.join('\n')
}

export function hasDesignSceneContent(sceneJson: string): boolean {
  return parseSceneElements(sceneJson).some((element) => !element.isDeleted)
}
