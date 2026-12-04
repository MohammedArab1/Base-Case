import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ReferencePackManager } from './reference-pack-manager'

const roots: string[] = []

interface ZipEntrySpec {
  readonly name: string
  readonly data?: Buffer
}

function createStoredZip(entries: readonly ZipEntrySpec[]): Buffer {
  const localParts: Buffer[] = []
  const centralParts: Buffer[] = []
  let offset = 0

  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8')
    const data = entry.data ?? Buffer.alloc(0)

    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0x0800, 6)
    local.writeUInt32LE(data.length, 18)
    local.writeUInt32LE(data.length, 22)
    local.writeUInt16LE(name.length, 26)
    localParts.push(local, name, data)

    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(0x0314, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(0x0800, 8)
    central.writeUInt32LE(data.length, 20)
    central.writeUInt32LE(data.length, 24)
    central.writeUInt16LE(name.length, 28)
    central.writeUInt32LE((0o100644 << 16) >>> 0, 38)
    central.writeUInt32LE(offset, 42)
    centralParts.push(central, name)

    offset += local.length + name.length + data.length
  }

  const central = Buffer.concat(centralParts)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(entries.length, 8)
  end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(central.length, 12)
  end.writeUInt32LE(offset, 16)

  return Buffer.concat([...localParts, central, end])
}

function referenceFile(): string {
  return JSON.stringify({
    schemaVersion: 1,
    language: 'python',
    version: 'Python 3.12',
    license: 'CC-BY-SA-4.0',
    attribution: 'Original reference material.',
    entries: [
      {
        id: 'python/extra-example',
        kind: 'syntax',
        symbol: 'extra',
        title: 'Extra entry',
        aliases: [],
        summary: 'An optional pack entry.',
        body: 'Example body.',
        seeAlso: [],
      },
    ],
  })
}

afterEach(() => {
  for (const root of roots.splice(0)) {
    rmSync(root, { recursive: true, force: true })
  }
})

function writePack(root: string): void {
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
          id: 'python/extra-example',
          kind: 'syntax',
          symbol: 'extra',
          title: 'Extra entry',
          aliases: [],
          summary: 'An optional pack entry.',
          body: 'Example body.',
          seeAlso: [],
        },
      ],
    }),
  )
}

describe('ReferencePackManager', () => {
  it('lists and removes installed reference packs', async () => {
    const root = mkdtempSync(join(tmpdir(), 'base-case-reference-pack-'))
    roots.push(root)
    writePack(root)
    const reload = vi.fn(async () => undefined)
    const manager = new ReferencePackManager(root, reload)

    const packs = await manager.list()
    expect(packs).toEqual([
      {
        id: 'python-extra',
        name: 'Python extra',
        version: '1.0.0',
        license: 'CC-BY-SA-4.0',
        attribution: 'Original reference material.',
        entryCount: 1,
      },
    ])

    const remaining = await manager.remove('python-extra')
    expect(remaining).toEqual([])
    expect(reload).toHaveBeenCalledOnce()
  })

  it('rejects invalid pack ids on removal', async () => {
    const root = mkdtempSync(join(tmpdir(), 'base-case-reference-pack-'))
    roots.push(root)
    const manager = new ReferencePackManager(root, async () => undefined)

    await expect(manager.remove('../escape')).rejects.toThrow('not installed')
  })

  it('installs a pack from an HTTP URL', async () => {
    const archive = createStoredZip([
      {
        name: 'reference-pack.json',
        data: Buffer.from(
          JSON.stringify({
            schemaVersion: 1,
            id: 'python-extra',
            name: 'Python extra',
            version: '1.0.0',
            license: 'CC-BY-SA-4.0',
            attribution: 'Original reference material.',
            files: ['entries.json'],
          }),
        ),
      },
      { name: 'entries.json', data: Buffer.from(referenceFile()) },
    ])
    const server = createServer((_request, response) => {
      response.writeHead(200, {
        'content-type': 'application/zip',
        'content-length': archive.length,
      })
      response.end(archive)
    })

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))

    try {
      const address = server.address()
      if (typeof address !== 'object' || address === null) {
        throw new Error('Could not start the reference-pack test server.')
      }

      const root = mkdtempSync(join(tmpdir(), 'base-case-reference-pack-'))
      roots.push(root)
      const reload = vi.fn(async () => undefined)
      const manager = new ReferencePackManager(root, reload)
      const url = `http://127.0.0.1:${address.port}/pack.zip`

      const installed = await manager.installFromUrl(url)
      expect(installed).toEqual({
        id: 'python-extra',
        name: 'Python extra',
        version: '1.0.0',
        license: 'CC-BY-SA-4.0',
        attribution: 'Original reference material.',
        entryCount: 1,
      })
      expect(reload).toHaveBeenCalledOnce()
      expect(await manager.list()).toHaveLength(1)

      await expect(manager.installFromUrl(url)).rejects.toThrow('already installed')
      expect(reload).toHaveBeenCalledOnce()
    } finally {
      server.close()
    }
  })
})
