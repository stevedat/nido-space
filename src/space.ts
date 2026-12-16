import { existsSync, readdirSync, statSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { basename, dirname, extname, isAbsolute, join, relative, sep } from 'node:path'
import { readSpaceChecklist, saveSpaceChecklist } from './checklist.js'
import { computeFileSha256, readSpaceLineage, saveSpaceLineage } from './lineage.js'
import {
  isApprovedSpaceFolder,
  isSafeNidoChild,
  isValidRole,
  matchFolderRule,
  normalizeDefaultSkills,
  normalizeFolderRules,
  readSpaceGuide,
  readSpaceManifest,
  resolveBaseEnabled,
  resolveEffectiveRole,
} from './manifest.js'
import {
  isHiddenEntry,
  isInsideRoot,
  normalizeRelPosix,
  realOrResolved,
  scanSpaceFiles,
} from './path-safety.js'
import { isValidPreset, SPACE_PRESETS } from './presets.js'
import {
  NIDO_DIR,
  SPACE_GUIDE_FILE,
  SPACE_GUIDE_MAX_BYTES,
  SPACE_MANIFEST_FILE,
  SPACE_MAX_DEPTH,
  SPACE_MAX_FILES,
  type AtomicWriter,
  type DetectedSpace,
  type FileSpaceContext,
  type LocalSpaceSnapshot,
  type SpaceFileEntry,
  type SpaceFileRole,
  type SpaceFolderOption,
  type SpaceFolderRule,
  type SpaceLineageEntry,
  type SpaceManifest,
  type SpaceManifestPatch,
  type SpacePresetId,
} from './types.js'

export function inspectLocalSpace(
  folderPath: string,
  approvedRoots: readonly string[],
): LocalSpaceSnapshot {
  if (!isApprovedSpaceFolder(folderPath, approvedRoots)) {
    throw new Error('space folder is outside approved roots')
  }
  const realFolder = realOrResolved(folderPath)
  const { manifest, hasManifest, warning } = readSpaceManifest(realFolder)
  const guide = readSpaceGuide(realFolder)
  const scanned = scanSpaceFiles(realFolder, {
    maxDepth: SPACE_MAX_DEPTH,
    maxFiles: SPACE_MAX_FILES,
  })
  const excluded = new Set(manifest.excluded)
  const included = new Set(manifest.included ?? [])
  const files: SpaceFileEntry[] = []

  for (const item of scanned.files) {
    if (!isInsideRoot(realFolder, item.path)) continue
    const realItem = realOrResolved(item.path)
    const rawRel = relative(realFolder, realItem).split(sep).join('/')
    const relPath = normalizeRelPosix(rawRel)
    if (!relPath) continue
    const parent = dirname(realItem)
    const name = basename(realItem)
    const resolved = resolveEffectiveRole(relPath, manifest)
    const baseEnabled = resolveBaseEnabled(resolved)
    const enabled = excluded.has(relPath) ? false : included.has(relPath) ? true : baseEnabled
    files.push({
      path: realItem,
      relPath,
      name,
      folder: basename(parent) || basename(realFolder) || realFolder,
      folderPath: parent,
      ext: extname(name).slice(1).toLowerCase(),
      sizeBytes: item.sizeBytes,
      role: resolved.role,
      roleSource: resolved.roleSource,
      enabled,
    })
  }

  files.sort((a, b) => a.relPath.localeCompare(b.relPath))
  const checklistResult = readSpaceChecklist(realFolder)
  const checklistItems = checklistResult.checklist.items
  const blockingCount = checklistItems.filter((item) => item.blocking && item.status !== 'ok').length

  return {
    folderPath: realFolder,
    name: manifest.name || basename(realFolder) || realFolder,
    ...(manifest.preset ? { preset: manifest.preset } : {}),
    hasManifest,
    ...(warning ? { manifestWarning: warning } : {}),
    guideText: guide.text,
    guidePath: guide.path,
    guideTruncated: guide.truncated,
    files,
    folderRules: manifest.folderRules ?? [],
    excluded: manifest.excluded,
    included: manifest.included ?? [],
    defaultSkills: manifest.defaultSkills ?? [],
    checklistCount: checklistItems.length,
    blockingCount,
    truncated: scanned.truncated,
  }
}

export async function saveSpaceManifest(
  folderPath: string,
  approvedRoots: readonly string[],
  patch: SpaceManifestPatch,
  writeAtomic: AtomicWriter,
): Promise<LocalSpaceSnapshot> {
  if (!isApprovedSpaceFolder(folderPath, approvedRoots)) {
    throw new Error('space folder is outside approved roots')
  }
  const realFolder = realOrResolved(folderPath)
  const nidoDir = join(realFolder, NIDO_DIR)
  const manifestPath = join(nidoDir, SPACE_MANIFEST_FILE)
  if (!isInsideRoot(realFolder, nidoDir)) {
    throw new Error('invalid .nido directory symlink')
  }
  if (existsSync(manifestPath) && !isInsideRoot(realFolder, manifestPath)) {
    throw new Error('invalid space manifest symlink')
  }

  const current = readSpaceManifest(realFolder).manifest
  const scanned = scanSpaceFiles(realFolder, {
    maxDepth: SPACE_MAX_DEPTH,
    maxFiles: SPACE_MAX_FILES,
  })
  const liveRelSet = new Set<string>()
  for (const item of scanned.files) {
    if (!isInsideRoot(realFolder, item.path)) continue
    const rel = normalizeRelPosix(relative(realFolder, realOrResolved(item.path)).split(sep).join('/'))
    if (rel) liveRelSet.add(rel)
  }

  const nextName =
    patch.name !== undefined
      ? patch.name.trim()
        ? patch.name.trim().slice(0, 120)
        : undefined
      : current.name

  const nextFolderRules =
    patch.folderRules !== undefined ? normalizeFolderRules(patch.folderRules) : (current.folderRules ?? [])
  const nextDefaultSkills =
    patch.defaultSkills !== undefined ? normalizeDefaultSkills(patch.defaultSkills) : (current.defaultSkills ?? [])

  const rawRoles = patch.roles !== undefined ? patch.roles : current.roles
  const nextRoles: Record<string, SpaceFileRole> = {}
  for (const [k, v] of Object.entries(rawRoles)) {
    const rel = normalizeRelPosix(k)
    if (!rel || !liveRelSet.has(rel) || !isValidRole(v)) continue
    const inheritedRole = matchFolderRule(rel, nextFolderRules)?.role ?? 'source'
    if (v !== inheritedRole) {
      nextRoles[rel] = v
    }
  }

  const tempManifest: Pick<SpaceManifest, 'roles' | 'folderRules'> = {
    roles: nextRoles,
    ...(nextFolderRules.length > 0 ? { folderRules: nextFolderRules } : {}),
  }
  const baseEnabledFor = (rel: string): boolean => resolveBaseEnabled(resolveEffectiveRole(rel, tempManifest))

  const normRelList = (list: readonly string[] | undefined): string[] =>
    (list ?? []).map(normalizeRelPosix).filter((r): r is string => Boolean(r))

  let rawExcluded = patch.excluded !== undefined ? normRelList(patch.excluded) : current.excluded
  let rawIncluded = patch.included !== undefined ? normRelList(patch.included) : (current.included ?? [])
  if (patch.excluded !== undefined && patch.included === undefined) {
    const excludedLookup = new Set(rawExcluded)
    rawIncluded = rawIncluded.filter((r) => !excludedLookup.has(r))
  } else if (patch.included !== undefined && patch.excluded === undefined) {
    const includedLookup = new Set(rawIncluded)
    rawExcluded = rawExcluded.filter((r) => !includedLookup.has(r))
  }

  const nextExcluded = [
    ...new Set(rawExcluded.filter((r) => liveRelSet.has(r) && baseEnabledFor(r))),
  ].sort()
  const nextExcludedSet = new Set(nextExcluded)
  const nextIncluded = [
    ...new Set(rawIncluded.filter((r) => liveRelSet.has(r) && !baseEnabledFor(r) && !nextExcludedSet.has(r))),
  ].sort()

  const nextPreset =
    patch.preset !== undefined
      ? isValidPreset(patch.preset)
        ? patch.preset
        : undefined
      : current.preset

  const nextManifest: SpaceManifest = {
    schemaVersion: 1,
    ...(nextName ? { name: nextName } : {}),
    ...(nextPreset ? { preset: nextPreset } : {}),
    excluded: nextExcluded,
    ...(nextIncluded.length > 0 ? { included: nextIncluded } : {}),
    roles: nextRoles,
    ...(nextFolderRules.length > 0 ? { folderRules: nextFolderRules } : {}),
    ...(nextDefaultSkills.length > 0 ? { defaultSkills: nextDefaultSkills } : {}),
    updatedAt: new Date().toISOString(),
  }

  await mkdir(nidoDir, { recursive: true })
  await writeAtomic(manifestPath, Buffer.from(`${JSON.stringify(nextManifest, null, 2)}\n`, 'utf8'))
  return inspectLocalSpace(realFolder, approvedRoots)
}

export async function saveSpaceGuide(
  folderPath: string,
  approvedRoots: readonly string[],
  content: string,
  writeAtomic: AtomicWriter,
): Promise<LocalSpaceSnapshot> {
  if (!isApprovedSpaceFolder(folderPath, approvedRoots)) {
    throw new Error('space folder is outside approved roots')
  }
  const text = typeof content === 'string' ? content : ''
  const bytes = Buffer.from(text, 'utf8')
  if (bytes.byteLength > SPACE_GUIDE_MAX_BYTES) {
    throw new Error(`guide exceeds ${SPACE_GUIDE_MAX_BYTES} bytes`)
  }
  const realFolder = realOrResolved(folderPath)
  const nidoDir = join(realFolder, NIDO_DIR)
  const guidePath = join(nidoDir, SPACE_GUIDE_FILE)
  if (!isInsideRoot(realFolder, nidoDir)) {
    throw new Error('invalid .nido directory symlink')
  }
  if (existsSync(guidePath) && !isInsideRoot(realFolder, guidePath)) {
    throw new Error('invalid space guide symlink')
  }

  await mkdir(nidoDir, { recursive: true })
  await writeAtomic(guidePath, bytes)
  return inspectLocalSpace(realFolder, approvedRoots)
}

function folderHasSpace(dirPath: string): boolean {
  return (
    existsSync(join(dirPath, NIDO_DIR, SPACE_MANIFEST_FILE)) ||
    existsSync(join(dirPath, NIDO_DIR, SPACE_GUIDE_FILE))
  )
}

export function listSpaceFolderOptions(approvedRoots: readonly string[]): SpaceFolderOption[] {
  const seen = new Set<string>()
  const out: SpaceFolderOption[] = []

  for (const rawRoot of approvedRoots) {
    if (!rawRoot || !isAbsolute(rawRoot)) continue
    let realRoot: string
    try {
      if (!statSync(rawRoot).isDirectory()) continue
      realRoot = realOrResolved(rawRoot)
    } catch {
      continue
    }
    if (!seen.has(realRoot)) {
      seen.add(realRoot)
      const customName = readSpaceManifest(realRoot).manifest.name
      out.push({
        path: realRoot,
        name: customName || basename(realRoot) || realRoot,
        hasSpace: folderHasSpace(realRoot),
        isRoot: true,
      })
    }

    let entries: import('node:fs').Dirent[]
    try {
      entries = readdirSync(realRoot, { withFileTypes: true })
    } catch {
      continue
    }
    const subdirs: SpaceFolderOption[] = []
    for (const ent of entries) {
      if (!ent.isDirectory() || isHiddenEntry(realRoot, ent.name, true)) continue
      const childPath = join(realRoot, ent.name)
      if (!isInsideRoot(realRoot, childPath)) continue
      const realChild = realOrResolved(childPath)
      if (seen.has(realChild)) continue
      seen.add(realChild)
      const customName = readSpaceManifest(realChild).manifest.name
      subdirs.push({
        path: realChild,
        name: customName || ent.name,
        hasSpace: folderHasSpace(realChild),
        isRoot: false,
      })
    }
    subdirs.sort((a, b) => Number(b.hasSpace) - Number(a.hasSpace) || a.name.localeCompare(b.name))
    out.push(...subdirs)
  }

  return out
}

export function describeSpaceFolder(folderPath: string, isRoot = false): SpaceFolderOption {
  const realPath = realOrResolved(folderPath)
  const customName = readSpaceManifest(realPath).manifest.name
  return {
    path: realPath,
    name: customName || basename(realPath) || realPath,
    hasSpace: folderHasSpace(realPath),
    isRoot,
  }
}

export function findEnclosingSpace(
  filePath: string,
  approvedRoots: readonly string[],
): DetectedSpace | null {
  if (!filePath || !isAbsolute(filePath)) return null
  let st: ReturnType<typeof statSync>
  try {
    st = statSync(filePath)
  } catch {
    return null
  }
  const realTarget = realOrResolved(filePath)
  if (!approvedRoots.some((root) => root && isInsideRoot(root, realTarget))) {
    return null
  }

  let cursor = st.isDirectory() ? realTarget : dirname(realTarget)
  while (isApprovedSpaceFolder(cursor, approvedRoots)) {
    if (!isInsideRoot(cursor, realTarget)) break
    const hasManifest =
      existsSync(join(cursor, NIDO_DIR, SPACE_MANIFEST_FILE)) &&
      isSafeNidoChild(cursor, SPACE_MANIFEST_FILE)
    const hasGuide =
      existsSync(join(cursor, NIDO_DIR, SPACE_GUIDE_FILE)) &&
      isSafeNidoChild(cursor, SPACE_GUIDE_FILE)
    if (hasManifest || hasGuide) {
      const realSpace = realOrResolved(cursor)
      const name = readSpaceManifest(realSpace).manifest.name || basename(realSpace) || realSpace
      return {
        folderPath: realSpace,
        name,
        hasManifest,
        hasGuide,
      }
    }
    const parent = dirname(cursor)
    if (parent === cursor) break
    cursor = parent
  }

  return null
}

export async function snapshotSpaceLineage(
  folderPath: string,
  approvedRoots: readonly string[],
  writeAtomic: AtomicWriter,
) {
  const snap = inspectLocalSpace(folderPath, approvedRoots)
  const existing = new Map(
    readSpaceLineage(snap.folderPath).lineage.entries.map((e) => [e.relPath, e]),
  )
  const now = new Date().toISOString()
  const entries: SpaceLineageEntry[] = []
  for (const file of snap.files) {
    if (file.role !== 'source' && file.role !== 'template') continue
    if (!isInsideRoot(snap.folderPath, file.path)) continue
    try {
      const sha256 = computeFileSha256(file.path)
      const prev = existing.get(file.relPath)
      entries.push({
        relPath: file.relPath,
        ...(prev?.originPath ? { originPath: prev.originPath } : {}),
        ...(prev?.pageRange ? { pageRange: prev.pageRange } : {}),
        sha256,
        sizeBytes: file.sizeBytes,
        importedAt: prev?.importedAt || now,
        ...(prev?.note ? { note: prev.note } : {}),
      })
    } catch {
      /* skip unreadable files */
    }
  }
  return saveSpaceLineage(snap.folderPath, approvedRoots, entries, writeAtomic)
}

export async function initLocalSpaceFromPreset(
  folderPath: string,
  approvedRoots: readonly string[],
  opts: {
    preset: SpacePresetId
    name?: string
    createSubfolders?: boolean
    writeStarterGuide?: boolean
    writeStarterChecklist?: boolean
  },
  writeAtomic: AtomicWriter,
): Promise<LocalSpaceSnapshot> {
  if (!isApprovedSpaceFolder(folderPath, approvedRoots)) {
    throw new Error('space folder is outside approved roots')
  }
  const presetInfo =
    SPACE_PRESETS.find((p) => p.id === opts.preset) ?? SPACE_PRESETS[SPACE_PRESETS.length - 1]!
  const realFolder = realOrResolved(folderPath)
  const nidoDir = join(realFolder, NIDO_DIR)
  if (!isInsideRoot(realFolder, nidoDir)) {
    throw new Error('invalid .nido directory symlink')
  }

  if (opts.createSubfolders) {
    for (const sub of presetInfo.folders) {
      const cleanSub = normalizeRelPosix(sub)
      if (!cleanSub) continue
      const targetDir = join(realFolder, ...cleanSub.split('/'))
      if (!isInsideRoot(realFolder, targetDir)) continue
      await mkdir(targetDir, { recursive: true })
    }
  }

  const current = readSpaceManifest(realFolder).manifest
  const mergedRuleMap = new Map<string, SpaceFolderRule>()
  for (const r of presetInfo.folderRules) mergedRuleMap.set(r.prefix, r)
  for (const r of current.folderRules ?? []) mergedRuleMap.set(r.prefix, r)

  await saveSpaceManifest(
    realFolder,
    approvedRoots,
    {
      ...(opts.name ? { name: opts.name } : {}),
      preset: presetInfo.id,
      folderRules: [...mergedRuleMap.values()],
    },
    writeAtomic,
  )

  if (opts.writeStarterGuide !== false && presetInfo.starterGuide) {
    const existingGuide = readSpaceGuide(realFolder)
    if (!existingGuide.text.trim()) {
      await saveSpaceGuide(realFolder, approvedRoots, `${presetInfo.starterGuide}\n`, writeAtomic)
    }
  }

  if (opts.writeStarterChecklist !== false && presetInfo.starterChecklistItems.length > 0) {
    const existingChecklist = readSpaceChecklist(realFolder)
    if (!existingChecklist.hasChecklist) {
      await saveSpaceChecklist(
        realFolder,
        approvedRoots,
        {
          items: presetInfo.starterChecklistItems.map((it) => ({
            ...it,
            evidenceRefs: [],
            draftRefs: [],
          })),
        },
        writeAtomic,
      )
    }
  }

  return inspectLocalSpace(realFolder, approvedRoots)
}

export function inspectFileSpaceContext(
  filePath: string,
  approvedRoots: readonly string[],
): FileSpaceContext | null {
  const detected = findEnclosingSpace(filePath, approvedRoots)
  if (!detected) return null
  const realTarget = realOrResolved(filePath)
  if (!isInsideRoot(detected.folderPath, realTarget)) return null
  const relPath = normalizeRelPosix(
    relative(detected.folderPath, realTarget).split(sep).join('/'),
  )
  if (!relPath) return null
  const { manifest } = readSpaceManifest(detected.folderPath)
  const resolved = resolveEffectiveRole(relPath, manifest)
  const baseEnabled = resolveBaseEnabled(resolved)
  const excluded = new Set(manifest.excluded)
  const included = new Set(manifest.included ?? [])
  const enabled = excluded.has(relPath) ? false : included.has(relPath) ? true : baseEnabled
  const { checklist } = readSpaceChecklist(detected.folderPath)
  const blockingCount = checklist.items.filter((i) => i.blocking && i.status !== 'ok').length
  const linkedChecklistItems = checklist.items
    .filter((i) => i.evidenceRefs.includes(relPath) || i.draftRefs.includes(relPath))
    .map((i) => ({
      id: i.id,
      requirement: i.requirement,
      status: i.status,
      blocking: i.blocking,
    }))
  return {
    spaceFolderPath: detected.folderPath,
    spaceName: detected.name,
    relPath,
    role: resolved.role,
    roleSource: resolved.roleSource,
    enabled,
    blockingCount,
    linkedChecklistItems,
  }
}
