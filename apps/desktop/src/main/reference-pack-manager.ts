import { mkdir, mkdtemp, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  resolveWithinRoot,
  validateReferenceFile,
  validateReferencePackManifest,
} from '@base-case/schema'
import type { ReferencePackManifest } from '@base-case/schema'
import type { ReferencePackSummary } from '../shared/types'
import { AppError } from './ipc-errors'
import { defaultZipLimits, extractZip } from './zip'

const manifestName = 'reference-pack.json'
const maxDownloadBytes = defaultZipLimits.maxArchiveBytes

interface InstalledPack {
  readonly directory: string
  readonly manifest: ReferencePackManifest
  readonly entryCount: number
}

/**
 * Installs optional documentation packs into the user data folder. Packs are
 * plain JSON inside a ZIP; the same reference schema and Markdown renderer are
 * used as for the bundled library.
 */
export class ReferencePackManager {
  private readonly packsRoot: string

  constructor(
    userDataPath: string,
    private readonly reload: () => Promise<void>,
  ) {
    this.packsRoot = join(userDataPath, 'reference-packs')
  }

  async list(): Promise<ReferencePackSummary[]> {
    const packs = await this.installedPacks()

    return packs
      .map(({ manifest, entryCount }) => ({
        id: manifest.id,
        name: manifest.name,
        version: manifest.version,
        license: manifest.license,
        attribution: manifest.attribution,
        entryCount,
      }))
      .sort((left, right) => left.name.localeCompare(right.name))
  }

  async installFromUrl(url: string): Promise<ReferencePackSummary> {
    let parsed: URL
    try {
      parsed = new URL(url)
    } catch {
      throw new AppError('invalid_request', 'That reference-pack URL is not valid.')
    }

    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new AppError('invalid_request', 'Reference packs must use HTTP or HTTPS.')
    }

    await mkdir(this.packsRoot, { recursive: true })
    const workRoot = await mkdtemp(join(this.packsRoot, '..', 'reference-pack-'))
    const archivePath = join(workRoot, 'pack.zip')
    const extractRoot = join(workRoot, 'pack')

    try {
      const response = await fetch(parsed, {
        signal: AbortSignal.timeout(60_000),
      })

      if (!response.ok) {
        throw new AppError(
          'invalid_request',
          `The reference pack could not be downloaded (${response.status}).`,
        )
      }

      const contentLength = Number(response.headers.get('content-length') ?? '')
      if (Number.isFinite(contentLength) && contentLength > maxDownloadBytes) {
        throw new AppError('invalid_request', 'The reference pack is too large.')
      }

      const bytes = await readLimitedBody(response, maxDownloadBytes)
      await writeFile(archivePath, bytes)
      await extractZip(archivePath, extractRoot)

      const packRoot = await findPackRoot(extractRoot)
      if (!packRoot) {
        throw new AppError(
          'invalid_request',
          `The archive does not contain ${manifestName} at its root.`,
        )
      }

      const installed = await this.readPack(packRoot)
      if (!installed) {
        throw new AppError('invalid_request', 'The reference pack is invalid.')
      }

      if (await this.installedPackById(installed.manifest.id)) {
        throw new AppError('invalid_request', 'A reference pack with that id is already installed.')
      }

      const target = join(this.packsRoot, installed.manifest.id)
      await rename(packRoot, target)

      try {
        await this.reload()
      } catch (error) {
        await rm(target, { recursive: true, force: true }).catch(() => undefined)
        throw error
      }

      return {
        id: installed.manifest.id,
        name: installed.manifest.name,
        version: installed.manifest.version,
        license: installed.manifest.license,
        attribution: installed.manifest.attribution,
        entryCount: installed.entryCount,
      }
    } finally {
      await rm(workRoot, { recursive: true, force: true }).catch(() => undefined)
    }
  }

  async remove(packId: string): Promise<ReferencePackSummary[]> {
    const installed = await this.installedPackById(packId)
    if (!installed) {
      throw new AppError('not_found', 'That reference pack is not installed.')
    }

    await rm(installed.directory, { recursive: true, force: true })
    await this.reload()
    return this.list()
  }

  private async installedPacks(): Promise<InstalledPack[]> {
    let entries: string[]

    try {
      entries = await readdir(this.packsRoot)
    } catch {
      return []
    }

    const packs: InstalledPack[] = []

    for (const entry of entries) {
      const directory = join(this.packsRoot, entry)
      const pack = await this.readPack(directory)
      if (pack) {
        packs.push(pack)
      }
    }

    return packs
  }

  private async installedPackById(packId: string): Promise<InstalledPack | undefined> {
    return (await this.installedPacks()).find((pack) => pack.manifest.id === packId)
  }

  private async readPack(directory: string): Promise<InstalledPack | undefined> {
    try {
      const info = await stat(directory)
      if (!info.isDirectory()) {
        return undefined
      }

      const manifestRaw = JSON.parse(
        await readFile(join(directory, manifestName), 'utf8'),
      ) as unknown
      const validation = validateReferencePackManifest(manifestRaw, manifestName)
      if (!validation.ok || !validation.value) {
        return undefined
      }

      const manifest = validation.value
      let entryCount = 0
      const ids = new Set<string>()

      for (const file of manifest.files) {
        const path = resolveWithinRoot(directory, file)
        if (!path) {
          return undefined
        }

        const reference = validateReferenceFile(
          JSON.parse(await readFile(path, 'utf8')) as unknown,
          `${manifest.id}/${file}`,
        )

        if (!reference.ok || !reference.value) {
          return undefined
        }

        for (const entry of reference.value.entries) {
          if (ids.has(entry.id)) {
            return undefined
          }
          ids.add(entry.id)
          entryCount += 1
        }
      }

      return { directory, manifest, entryCount }
    } catch {
      return undefined
    }
  }
}

async function readLimitedBody(response: Response, limit: number): Promise<Buffer> {
  if (!response.body) {
    const bytes = Buffer.from(await response.arrayBuffer())
    if (bytes.byteLength > limit) {
      throw new AppError('invalid_request', 'The reference pack is too large.')
    }
    return bytes
  }

  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0

  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) {
        break
      }
      if (!value) {
        continue
      }

      total += value.byteLength
      if (total > limit) {
        await reader.cancel().catch(() => undefined)
        throw new AppError('invalid_request', 'The reference pack is too large.')
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }

  return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)))
}

async function findPackRoot(root: string): Promise<string | null> {
  if (await fileExists(join(root, manifestName))) {
    return root
  }

  let entries: string[]
  try {
    entries = await readdir(root)
  } catch {
    return null
  }

  const candidates: string[] = []
  for (const entry of entries) {
    const candidate = join(root, entry)
    if (await fileExists(join(candidate, manifestName))) {
      candidates.push(candidate)
    }
  }

  return candidates.length === 1 ? candidates[0]! : null
}

async function fileExists(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile()
  } catch {
    return false
  }
}
