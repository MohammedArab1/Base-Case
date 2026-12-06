import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  app: {
    isPackaged: false,
    getAppPath: () => process.cwd(),
  },
}))

import { AppDatabase } from './database'
import { ReferenceRepository } from './reference'
import { ReferenceIndexRepository } from './repositories/reference-index'

const temporaryRoots: string[] = []

afterEach(() => {
  delete process.env.BASE_CASE_CONTENT_PATH
  for (const root of temporaryRoots.splice(0)) {
    rmSync(root, { recursive: true, force: true })
  }
})

describe('ReferenceRepository', () => {
  it('loads the bundled reference library', async () => {
    process.env.BASE_CASE_CONTENT_PATH = join(process.cwd(), '../../content')
    const reference = new ReferenceRepository()

    await reference.initialize()

    expect(reference.count()).toBeGreaterThan(120)
    expect(reference.list('python').length).toBeGreaterThan(5)
    expect(reference.get('python/dict-get').title).toBe('dict.get(key, default)')
    expect(reference.get('python/conditionals').title).toBe('Conditionals and truthiness')
    expect(reference.get('typescript/variables').title).toBe('Variables, let, const, and scope')
    expect(reference.get('java/loops').title).toBe('for, enhanced for, and while loops')
    expect(reference.get('go/variables').title).toBe('Variables, zero values, and constants')
    expect(reference.get('go/container-heap').language).toBe('go')
  })

  it('loads an installed optional reference pack', async () => {
    process.env.BASE_CASE_CONTENT_PATH = join(process.cwd(), '../../content')
    const root = mkdtempSync(join(tmpdir(), 'base-case-reference-pack-'))
    temporaryRoots.push(root)
    const directory = join(root, 'reference-packs', 'python-extra')
    mkdirSync(directory, { recursive: true })
    writeFileSync(
      join(directory, 'reference-pack.json'),
      JSON.stringify({
        schemaVersion: 1,
        id: 'python-extra',
        name: 'Python extra',
        version: '1.0.0',
        license: 'CC-BY-SA-4.0',
        attribution: 'Original reference material.',
        files: ['entries.json'],
      }),
    )
    writeFileSync(
      join(directory, 'entries.json'),
      JSON.stringify({
        schemaVersion: 1,
        language: 'python',
        version: 'Python 3.12',
        license: 'CC-BY-SA-4.0',
        attribution: 'Original reference material.',
        entries: [
          {
            id: 'python/extra-test',
            kind: 'syntax',
            symbol: 'extra',
            title: 'Extra entry',
            aliases: [],
            summary: 'Optional pack entry.',
            body: 'Body.',
            seeAlso: [],
          },
        ],
      }),
    )

    const reference = new ReferenceRepository()
    await reference.initialize(join(root, 'reference-packs'))

    expect(reference.get('python/extra-test').title).toBe('Extra entry')
  })

  it('rejects malformed reference data', async () => {
    const root = mkdtempSync(join(tmpdir(), 'base-case-reference-'))
    temporaryRoots.push(root)
    process.env.BASE_CASE_CONTENT_PATH = root
    mkdirSync(join(root, 'reference'))
    writeFileSync(
      join(root, 'reference', 'bad.json'),
      JSON.stringify({ schemaVersion: 1, language: 'python', entries: [] }),
    )

    await expect(new ReferenceRepository().initialize()).rejects.toThrow(
      'Reference file is invalid',
    )
  })
})

describe('ReferenceIndexRepository', () => {
  it('searches by symbol, alias, and language', async () => {
    process.env.BASE_CASE_CONTENT_PATH = join(process.cwd(), '../../content')
    const reference = new ReferenceRepository()
    await reference.initialize()

    const directory = mkdtempSync(join(tmpdir(), 'base-case-reference-index-'))
    temporaryRoots.push(directory)
    const database = new AppDatabase(directory)

    try {
      const index = new ReferenceIndexRepository(database)
      index.replace(reference.indexRows())

      expect(index.count()).toBe(reference.count())
      expect(index.search('priority queue', 'java')).toContain('java/priority-queue')
      expect(index.search('prio', 'python')).toContain('python/heapq')
      expect(index.search('map lookup', 'go')).toContain('go/map-comma-ok')
      expect(index.search('dict.get', 'python')[0]).toBe('python/dict-get')
      expect(index.search('heapq', 'python')[0]).toBe('python/heapq')
      expect(index.search('')).toEqual([])
    } finally {
      database.close()
    }
  })
})
