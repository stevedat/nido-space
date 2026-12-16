import { createHash } from 'node:crypto'
import {
  existsSync,
  lstatSync,
  readFileSync,
  statSync,
  type BigIntStats,
} from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { isApprovedSpaceFolder, isSafeNidoChild } from './manifest.js'
import { isInsideRoot, normalizeRelPosix, realOrResolved } from './path-safety.js'
import {
  NIDO_DIR,
  SPACE_LINEAGE_FILE,
  SPACE_MAX_LINEAGE_ENTRIES,
  SPACE_SCHEMA_VERSION,
  type AtomicWriter,
  type SpaceLineage,
  type SpaceLineageEntry,
  type SpaceLineageStatus,
} from './types.js'

interface Sha256CacheEntry {
  ino: bigint
  size: bigint
  mtimeNs: bigint
  ctimeNs: bigint
  sha256: string
}

const SHA256_CACHE_MAX = 2000
const sha256Cache = new Map<string, Sha256CacheEntry>()

export function computeFileSha256(absPath: string, options?: { bypassCache?: boolean }): string {
  const realPath = realOrResolved(absPath)
  let st: BigIntStats | null = null
  try {
    st = statSync(realPath, { bigint: true })
  } catch {
    st = null
  }
  if (!options?.bypassCache && st) {
    const cached = sha256Cache.get(realPath)
    if (
      cached &&
      cached.ino === st.ino &&
      cached.size === st.size &&
      cached.mtimeNs === st.mtimeNs &&
      cached.ctimeNs === st.ctimeNs
    ) {
      return cached.sha256
    }
  }
  const buf = readFileSync(realPath)
  const sha256 = createHash('sha256').update(buf).digest('hex')
  if (st) {
    if (sha256Cache.size >= SHA256_CACHE_MAX) {
      const oldestKey = sha256Cache.keys().next().value
      if (oldestKey !== undefined) sha256Cache.delete(oldestKey)
    }
    sha256Cache.set(realPath, {
      ino: st.ino,
      size: st.size,
      mtimeNs: st.mtimeNs,
      ctimeNs: st.ctimeNs,
      sha256,
    })
  }
  return sha256
}

function normalizeLineageEntries(raw: unknown): SpaceLineageEntry[] {
  if (!Array.isArray(raw)) return []
  const byRel = new Map<string, SpaceLineageEntry>()
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const rec = item as Record<string, unknown>
    const relPath = normalizeRelPosix(typeof rec.relPath === 'string' ? rec.relPath : '')
    const sha256 =
      typeof rec.sha256 === 'string' && /^[a-f0-9]{64}$/i.test(rec.sha256.trim())
        ? rec.sha256.trim().toLowerCase()
        : ''
    if (!relPath || !sha256) continue
    const sizeBytes =
      typeof rec.sizeBytes === 'number' && Number.isFinite(rec.sizeBytes) && rec.sizeBytes >= 0
        ? Math.floor(rec.sizeBytes)
        : 0
    const originPath =
      typeof rec.originPath === 'string' && rec.originPath.trim()
        ? rec.originPath.trim().slice(0, 500)
        : undefined
    const pageRange =
      typeof rec.pageRange === 'string' && rec.pageRange.trim()
        ? rec.pageRange.trim().slice(0, 60)
        : undefined
    const note =
      typeof rec.note === 'string' && rec.note.trim() ? rec.note.trim().slice(0, 500) : undefined
    byRel.set(relPath, {
      relPath,
      ...(originPath ? { originPath } : {}),
      ...(pageRange ? { pageRange } : {}),
      sha256,
      sizeBytes,
      importedAt: typeof rec.importedAt === 'string' ? rec.importedAt : '',
      ...(note ? { note } : {}),
    })
  }
  return [...byRel.values()]
    .sort((a, b) => a.relPath.localeCompare(b.relPath))
    .slice(0, SPACE_MAX_LINEAGE_ENTRIES)
}

export function readSpaceLineage(folderPath: string): {
  lineage: SpaceLineage
  hasLineage: boolean
  warning?: string
} {
  const realFolder = realOrResolved(folderPath)
  const lineagePath = join(realFolder, NIDO_DIR, SPACE_LINEAGE_FILE)
  const empty = (hasLineage: boolean, warning?: string) => ({
    lineage: { schemaVersion: 1 as const, entries: [], updatedAt: '' },
    hasLineage,
    ...(warning ? { warning } : {}),
  })
  if (!existsSync(lineagePath)) return empty(false)
  if (!isSafeNidoChild(realFolder, SPACE_LINEAGE_FILE)) {
    return empty(true, 'invalid-lineage')
  }
  let rawText: string
  try {
    const st = lstatSync(lineagePath)
    if (!st.isFile() || st.size > 2 * 1024 * 1024) return empty(true, 'invalid-lineage')
    rawText = readFileSync(lineagePath, 'utf8')
  } catch {
    return empty(true, 'invalid-lineage')
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(rawText)
  } catch {
    return empty(true, 'invalid-lineage')
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return empty(true, 'invalid-lineage')
  }
  const obj = parsed as Record<string, unknown>
  if (obj.schemaVersion !== SPACE_SCHEMA_VERSION) {
    return empty(true, 'invalid-lineage')
  }
  return {
    lineage: {
      schemaVersion: 1,
      entries: normalizeLineageEntries(obj.entries),
      updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : '',
    },
    hasLineage: true,
  }
}

export function inspectSpaceLineage(
  folderPath: string,
  approvedRoots: readonly string[],
): {
  entries: SpaceLineageStatus[]
  hasLineage: boolean
  warning?: string
  updatedAt: string
  summary: { fresh: number; modified: number; missing: number }
} {
  if (!isApprovedSpaceFolder(folderPath, approvedRoots)) {
    throw new Error('space folder is outside approved roots')
  }
  const realFolder = realOrResolved(folderPath)
  const { lineage, hasLineage, warning } = readSpaceLineage(realFolder)
  const statuses: SpaceLineageStatus[] = lineage.entries.map((entry) => {
    const absPath = join(realFolder, ...entry.relPath.split('/'))
    if (!existsSync(absPath) || !isInsideRoot(realFolder, absPath)) {
      return { ...entry, state: 'missing' }
    }
    try {
      const st = statSync(absPath)
      if (!st.isFile()) return { ...entry, state: 'missing' }
      const currentSha256 = computeFileSha256(absPath)
      return {
        ...entry,
        currentSha256,
        state: currentSha256 === entry.sha256 ? 'fresh' : 'modified',
      }
    } catch {
      return { ...entry, state: 'missing' }
    }
  })
  const summary = {
    fresh: statuses.filter((s) => s.state === 'fresh').length,
    modified: statuses.filter((s) => s.state === 'modified').length,
    missing: statuses.filter((s) => s.state === 'missing').length,
  }
  return {
    entries: statuses,
    hasLineage,
    ...(warning ? { warning } : {}),
    updatedAt: lineage.updatedAt,
    summary,
  }
}

export async function saveSpaceLineage(
  folderPath: string,
  approvedRoots: readonly string[],
  entries: readonly SpaceLineageEntry[],
  writeAtomic: AtomicWriter,
): Promise<ReturnType<typeof inspectSpaceLineage>> {
  if (!isApprovedSpaceFolder(folderPath, approvedRoots)) {
    throw new Error('space folder is outside approved roots')
  }
  const realFolder = realOrResolved(folderPath)
  const nidoDir = join(realFolder, NIDO_DIR)
  const lineagePath = join(nidoDir, SPACE_LINEAGE_FILE)
  if (!isInsideRoot(realFolder, nidoDir)) {
    throw new Error('invalid .nido directory symlink')
  }
  if (existsSync(lineagePath) && !isInsideRoot(realFolder, lineagePath)) {
    throw new Error('invalid space lineage symlink')
  }
  const next: SpaceLineage = {
    schemaVersion: 1,
    entries: normalizeLineageEntries(entries),
    updatedAt: new Date().toISOString(),
  }
  await mkdir(nidoDir, { recursive: true })
  await writeAtomic(lineagePath, Buffer.from(`${JSON.stringify(next, null, 2)}\n`, 'utf8'))
  return inspectSpaceLineage(realFolder, approvedRoots)
}

export function renderLineageTsv(entries: readonly SpaceLineageEntry[]): string {
  const header = 'relPath\toriginPath\tpageRange\tsha256\tsizeBytes\timportedAt\tnote'
  const clean = (v: string | undefined) => (v ?? '').replace(/[\t\r\n]+/g, ' ').trim()
  const rows = entries.map((e) =>
    [
      clean(e.relPath),
      clean(e.originPath),
      clean(e.pageRange),
      e.sha256,
      String(e.sizeBytes),
      clean(e.importedAt),
      clean(e.note),
    ].join('\t'),
  )
  return `${[header, ...rows].join('\n')}\n`
}
