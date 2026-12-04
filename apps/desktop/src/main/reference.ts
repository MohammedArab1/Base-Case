import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { validateReferenceFile } from '@base-case/schema'
import type { ReferenceEntry as SchemaReferenceEntry } from '@base-case/schema'
import type { ReferenceEntry, ReferenceLanguage, ReferenceSummary } from '../shared/types'
import { contentRoot } from './content'

interface LoadedReference {
  readonly entry: ReferenceEntry
}

const languageOrder: Record<ReferenceLanguage, number> = {
  python: 0,
  typescript: 1,
  java: 2,
  go: 3,
}

/**
 * Loads the bundled offline reference library. Reference files are data, not
 * executable modules; the renderer receives only validated Markdown and
 * metadata.
 */
export class ReferenceRepository {
  private readonly entries = new Map<string, LoadedReference>()

  async initialize(): Promise<void> {
    this.entries.clear()

    const root = join(contentRoot(), 'reference')
    let files: string[]

    try {
      files = (await readdir(root)).filter((file) => file.endsWith('.json')).sort()
    } catch (error) {
      throw new Error(
        `Could not read the bundled reference library at ${root}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      )
    }

    if (files.length === 0) {
      throw new Error(`The bundled reference library is empty: ${root}`)
    }

    for (const file of files) {
      const path = join(root, file)
      const raw = JSON.parse(await readFile(path, 'utf8')) as unknown
      const validation = validateReferenceFile(raw, `reference/${file}`)

      if (!validation.ok || !validation.value) {
        const details = validation.issues
          .map((issue) => `${issue.path}: ${issue.message}`)
          .join('\n')
        throw new Error(`Reference file is invalid: ${path}\n${details}`)
      }

      const reference = validation.value

      for (const entry of reference.entries) {
        if (this.entries.has(entry.id)) {
          throw new Error(`Duplicate reference id "${entry.id}" in ${path}`)
        }

        this.entries.set(entry.id, {
          entry: toSharedEntry(reference, entry),
        })
      }
    }
  }

  list(language?: ReferenceLanguage): ReferenceSummary[] {
    return [...this.entries.values()]
      .map(({ entry }) => summary(entry))
      .filter((entry) => language === undefined || entry.language === language)
      .sort(
        (left, right) =>
          languageOrder[left.language] - languageOrder[right.language] ||
          left.title.localeCompare(right.title),
      )
  }

  get(referenceId: string): ReferenceEntry {
    const loaded = this.entries.get(referenceId)

    if (!loaded) {
      throw new Error(`Unknown reference entry: ${referenceId}`)
    }

    return loaded.entry
  }

  summaries(ids: readonly string[]): ReferenceSummary[] {
    return ids
      .map((id) => this.entries.get(id)?.entry)
      .filter((entry): entry is ReferenceEntry => entry !== undefined)
      .map(summary)
  }

  indexRows(): readonly ReferenceIndexRow[] {
    return [...this.entries.values()].map(({ entry }) => ({
      id: entry.id,
      language: entry.language,
      kind: entry.kind,
      title: entry.title,
      symbol: entry.symbol,
      aliases: entry.aliases.join(' '),
      body: entry.body,
    }))
  }

  count(): number {
    return this.entries.size
  }
}

export interface ReferenceIndexRow {
  readonly id: string
  readonly language: ReferenceLanguage
  readonly kind: string
  readonly title: string
  readonly symbol: string
  readonly aliases: string
  readonly body: string
}

function summary(entry: ReferenceEntry): ReferenceSummary {
  return {
    id: entry.id,
    language: entry.language,
    kind: entry.kind,
    symbol: entry.symbol,
    title: entry.title,
    summary: entry.summary,
    aliases: entry.aliases,
    version: entry.version,
  }
}

function toSharedEntry(
  reference: {
    readonly language: ReferenceLanguage
    readonly version: string
    readonly license: string
    readonly attribution: string
  },
  entry: SchemaReferenceEntry,
): ReferenceEntry {
  return {
    id: entry.id,
    language: reference.language,
    kind: entry.kind,
    symbol: entry.symbol,
    title: entry.title,
    summary: entry.summary,
    aliases: entry.aliases,
    version: reference.version,
    body: entry.body,
    example: entry.example,
    returns: entry.returns,
    complexity: entry.complexity,
    seeAlso: entry.seeAlso,
    license: reference.license,
    attribution: reference.attribution,
  }
}
