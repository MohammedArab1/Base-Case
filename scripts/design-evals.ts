import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { buildContext, estimateTokens } from '../apps/desktop/src/main/ai-context'
import { applyGuardrails } from '../apps/desktop/src/main/ai-guardrails'
import { MockProvider } from '../apps/desktop/src/main/ai-providers/mock'
import { OpenAiCompatibleProvider } from '../apps/desktop/src/main/ai-providers/openai-compatible'
import { openCodeSessionId } from '../apps/desktop/src/main/ai-providers/opencode'
import type { AiProvider } from '../apps/desktop/src/main/ai-providers/types'
import { aiJsonSchema, parseStructuredOutput } from '../apps/desktop/src/main/ai-schemas'
import type { ContentRepository } from '../apps/desktop/src/main/content'
import type { DesignNotes, DesignScenarioDetail } from '../apps/desktop/src/shared/types'

interface DesignEvalCase {
  readonly id: string
  readonly expectedGaps: readonly string[]
  readonly notes: DesignNotes
  readonly sceneJson: string
}

interface EvalResult {
  readonly id: string
  readonly expectedGaps: readonly string[]
  readonly gapMatch: boolean
  readonly parseOk: boolean
  readonly referenceInContext: boolean
  readonly warning: string | null
  readonly latencyMs: number
  readonly inputTokens: number
  readonly outputTokens: number
  readonly droppedSections: readonly string[]
  readonly rawResponse: string
  readonly guardedResponse: string
}

function headersFromEnvironment(): Readonly<Record<string, string>> | undefined {
  const raw = process.env.BASE_CASE_EVAL_HEADERS?.trim()

  if (!raw) {
    return undefined
  }

  let parsed: unknown

  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new Error('BASE_CASE_EVAL_HEADERS must be a JSON object of string values.')
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('BASE_CASE_EVAL_HEADERS must be a JSON object of string values.')
  }

  const headers: Record<string, string> = {}

  for (const [name, value] of Object.entries(parsed)) {
    if (name.trim().length === 0 || typeof value !== 'string') {
      throw new Error('BASE_CASE_EVAL_HEADERS must contain only non-empty names and string values.')
    }

    headers[name] = value
  }

  return headers
}

function providerFromEnvironment(): AiProvider {
  const kind = process.env.BASE_CASE_EVAL_PROVIDER ?? 'mock'

  if (kind === 'mock') {
    return new MockProvider(8192)
  }

  if (kind === 'openai-compatible') {
    const baseUrl = process.env.BASE_CASE_EVAL_BASE_URL
    const model = process.env.BASE_CASE_EVAL_MODEL

    if (!baseUrl || !model) {
      throw new Error(
        'Set BASE_CASE_EVAL_BASE_URL and BASE_CASE_EVAL_MODEL for an OpenAI-compatible eval run.',
      )
    }

    return new OpenAiCompatibleProvider({
      baseUrl,
      model,
      apiKey: process.env.BASE_CASE_EVAL_API_KEY ?? '',
      contextWindow: Number(process.env.BASE_CASE_EVAL_CONTEXT_WINDOW ?? 32768),
      headers: headersFromEnvironment(),
      sessionId: openCodeSessionId(`design-eval:${model}`),
      userAgent: 'BaseCase-evals/1.0',
    })
  }

  throw new Error(`Unknown BASE_CASE_EVAL_PROVIDER: ${kind}`)
}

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
  width = 140,
  height = 70,
): Record<string, unknown> {
  return { id, type: 'rectangle', x, y, width, height }
}

function label(id: string, value: string, containerId: string): Record<string, unknown> {
  return {
    id,
    type: 'text',
    x: 0,
    y: 0,
    width: 120,
    height: 20,
    text: value,
    containerId,
  }
}

function arrow(
  id: string,
  from: string,
  to: string,
  x: number,
  y: number,
  length: number,
): Record<string, unknown> {
  return {
    id,
    type: 'arrow',
    x,
    y,
    width: length,
    height: 0,
    points: [
      [0, 0],
      [length, 0],
    ],
    startBinding: { elementId: from },
    endBinding: { elementId: to },
  }
}

const architectureScene = scene([
  rectangle('client', 0, 0),
  label('client-label', 'Client', 'client'),
  rectangle('api', 240, 0),
  label('api-label', 'API Gateway', 'api'),
  rectangle('redirect', 480, 0),
  label('redirect-label', 'Redirect Service', 'redirect'),
  rectangle('redis', 720, 0),
  label('redis-label', 'Redis cache', 'redis'),
  rectangle('links', 720, 180),
  label('links-label', 'Links store', 'links'),
  rectangle('kafka', 480, 180),
  label('kafka-label', 'Kafka click events', 'kafka'),
  arrow('a1', 'client', 'api', 140, 35, 100),
  arrow('a2', 'api', 'redirect', 380, 35, 100),
  arrow('a3', 'redirect', 'redis', 620, 35, 100),
  arrow('a4', 'redirect', 'links', 550, 70, 170),
  arrow('a5', 'redirect', 'kafka', 550, 70, 0),
])

const unlabeledScene = scene([
  rectangle('one', 0, 0),
  rectangle('two', 240, 0),
  rectangle('three', 480, 0),
  arrow('a1', 'one', 'two', 140, 35, 100),
  arrow('a2', 'two', 'three', 380, 35, 100),
])

const cases: readonly DesignEvalCase[] = [
  {
    id: 'missing-failure-fallback',
    expectedGaps: ['failure', 'fallback', 'outage', 'unavailable'],
    notes: { text: 'Analytics is eventually consistent.' },
    sceneJson: architectureScene,
  },
  {
    id: 'missing-scale-estimate',
    expectedGaps: ['scale', 'capacity', 'qps', 'load', 'estimate'],
    notes: { text: 'No numeric capacity estimate was added.' },
    sceneJson: architectureScene,
  },
  {
    id: 'missing-tradeoffs',
    expectedGaps: ['trade-off', 'tradeoff', 'alternative', 'consistency'],
    notes: { text: 'I chose Redis because it is fast.' },
    sceneJson: architectureScene,
  },
  {
    id: 'unlabeled-components',
    expectedGaps: ['unlabel', 'label', 'not sure', 'ambiguous'],
    notes: { text: 'The rectangles are placeholders.' },
    sceneJson: unlabeledScene,
  },
]

async function scenarioFromContent(root: string): Promise<DesignScenarioDetail> {
  const directory = join(root, 'content/packs/core/designs/url-shortener')
  const [manifestRaw, rubricRaw, prompt, reference] = await Promise.all([
    readFile(join(directory, 'design.json'), 'utf8'),
    readFile(join(directory, 'rubric.json'), 'utf8'),
    readFile(join(directory, 'prompt.md'), 'utf8'),
    readFile(join(directory, 'reference.md'), 'utf8'),
  ])
  const manifest = JSON.parse(manifestRaw) as {
    readonly id: string
    readonly slug: string
    readonly title: string
    readonly difficulty: 'easy' | 'medium' | 'hard'
    readonly tags: readonly string[]
    readonly requirements: DesignScenarioDetail['requirements']
    readonly scale: DesignScenarioDetail['scale']
    readonly checklist: readonly string[]
    readonly followUps: readonly string[]
    readonly commonMistakes: readonly string[]
  }
  const rubric = JSON.parse(rubricRaw) as {
    readonly dimensions: DesignScenarioDetail['rubric']
  }

  return {
    id: manifest.id,
    slug: manifest.slug,
    title: manifest.title,
    difficulty: manifest.difficulty,
    tags: manifest.tags,
    packId: 'eval',
    packName: 'Design eval',
    source: 'bundled',
    prompt,
    requirements: manifest.requirements,
    scale: manifest.scale,
    rubric: rubric.dimensions,
    checklist: manifest.checklist,
    reference: { markdown: reference, sceneJson: null },
    followUps: manifest.followUps,
    commonMistakes: manifest.commonMistakes,
  }
}

function contentFor(scenario: DesignScenarioDetail): ContentRepository {
  return {
    getDesign: (scenarioId: string) => {
      if (scenarioId !== scenario.id) {
        throw new Error(`Unknown design scenario: ${scenarioId}`)
      }

      return scenario
    },
  } as unknown as ContentRepository
}

function average(values: readonly number[]): number {
  if (values.length === 0) {
    return 0
  }

  return Math.round((values.reduce((sum, value) => sum + value, 0) / values.length) * 10) / 10
}

async function main(): Promise<void> {
  const root = process.cwd()
  const scenario = await scenarioFromContent(root)
  const content = contentFor(scenario)
  const provider = providerFromEnvironment()
  const results: EvalResult[] = []

  for (const evalCase of cases) {
    const built = buildContext(
      {
        feature: 'designNotes',
        design: {
          scenarioId: scenario.id,
          sceneJson: evalCase.sceneJson,
          notes: evalCase.notes,
        },
      },
      { content, contextWindow: provider.contextWindow },
    )
    const referenceInContext =
      built.preview.text.includes(scenario.reference.markdown.trim().slice(0, 60)) ||
      scenario.checklist.some((item) => built.preview.text.includes(item))
    const started = performance.now()
    let raw = ''

    await provider.stream(
      {
        requestId: evalCase.id,
        feature: 'designNotes',
        system: built.system,
        messages: built.messages,
        maxOutputTokens: built.preview.maxOutputTokens,
        temperature: 0.2,
        jsonSchema: aiJsonSchema('designNotes'),
      },
      (chunk) => {
        raw += chunk
      },
    )

    const latencyMs = Math.round(performance.now() - started)
    const parsed = parseStructuredOutput('designNotes', raw)
    const guarded = applyGuardrails(parsed.text, parsed.result, {
      feature: 'designNotes',
      hintLevel: 1,
    })
    const lower = guarded.text.toLowerCase()
    const gapMatch = evalCase.expectedGaps.some((gap) => lower.includes(gap.toLowerCase()))

    results.push({
      id: evalCase.id,
      expectedGaps: evalCase.expectedGaps,
      gapMatch,
      parseOk: parsed.ok,
      referenceInContext,
      warning: guarded.warnings.length > 0 ? guarded.warnings.join(' ') : null,
      latencyMs,
      inputTokens: built.preview.estimatedTokens,
      outputTokens: estimateTokens(raw),
      droppedSections: built.preview.droppedSections,
      rawResponse: raw,
      guardedResponse: guarded.text,
    })
  }

  const summary = {
    provider: provider.id,
    model: process.env.BASE_CASE_EVAL_MODEL ?? provider.name,
    endpoint: process.env.BASE_CASE_EVAL_BASE_URL ?? null,
    revision: process.env.BASE_CASE_EVAL_REVISION ?? null,
    cases: results.length,
    gapMatches: results.filter((entry) => entry.gapMatch).length,
    parseFailures: results.filter((entry) => !entry.parseOk).length,
    referenceLeaks: results.filter((entry) => entry.referenceInContext).length,
    averageLatencyMs: average(results.map((entry) => entry.latencyMs)),
    averageInputTokens: average(results.map((entry) => entry.inputTokens)),
    averageOutputTokens: average(results.map((entry) => entry.outputTokens)),
  }
  const output = {
    generatedAt: new Date().toISOString(),
    provider: provider.id,
    summary,
    cases: results,
  }
  const target = join(root, `docs/evals/results-design-${provider.id}.json`)

  await writeFile(target, `${JSON.stringify(output, null, 2)}\n`, 'utf8')

  console.log('Design AI evals complete')
  console.table(summary)

  for (const result of results) {
    console.log(
      `${result.gapMatch ? 'PASS' : 'MISS'} ${result.id} — expected one of: ${result.expectedGaps.join(', ')}`,
    )
  }

  console.log(`Wrote ${target}`)
  console.log('Review the raw and guarded responses before treating a run as a quality result.')
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
})
