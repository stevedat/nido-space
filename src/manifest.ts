import { existsSync, lstatSync, readFileSync, statSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { isInsideRoot, normalizeRelPosix, realOrResolved } from './path-safety.js'
import { isValidPreset } from './presets.js'
import {
  NIDO_DIR,
  SPACE_GUIDE_FILE,
  SPACE_GUIDE_MAX_BYTES,
  SPACE_MANIFEST_FILE,
  SPACE_MAX_DEFAULT_SKILLS,
  SPACE_MAX_FOLDER_RULES,
  SPACE_SCHEMA_VERSION,
  type KbScope,
  type SpaceFileRole,
  type SpaceFolderRule,
  type SpaceManifest,
} from './types.js'

export function parseKbScope(raw: unknown): KbScope {
  if (!raw || typeof raw !== 'object') return { kind: 'starred' }
  const obj = raw as { kind?: unknown; folderPath?: unknown }
  if (obj.kind === 'none') return { kind: 'none' }
  if (obj.kind === 'folder' && typeof obj.folderPath === 'string' && obj.folderPath.trim()) {
    return { kind: 'folder', folderPath: obj.folderPath.trim() }
  }
  return { kind: 'starred' }
}

export function isApprovedSpaceFolder(
  folderPath: string,
  approvedRoots: readonly string[],
): boolean {
  if (!folderPath || !isAbsolute(folderPath)) return false
  try {
    if (!statSync(folderPath).isDirectory()) return false
  } catch {
    return false
  }
  return approvedRoots.some((root) => root && isInsideRoot(root, folderPath))
}

export function isSafeNidoChild(folderPath: string, childName: string): boolean {
  const realFolder = realOrResolved(folderPath)
  const nidoDir = join(realFolder, NIDO_DIR)
  if (!isInsideRoot(realFolder, nidoDir)) return false
  const target = join(nidoDir, childName)
  return isInsideRoot(realFolder, target)
}

export function isValidRole(value: unknown): value is SpaceFileRole {
  return value === 'source' || value === 'template' || value === 'output' || value === 'archive'
}

function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i)
    if (code < 32 || code === 127) return true
  }
  return false
}

function normalizeSkillName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const name = raw.trim()
  if (
    !name ||
    name.length > 100 ||
    name === '.' ||
    name === '..' ||
    name.includes('..') ||
    name.includes('/') ||
    name.includes('\\') ||
    hasControlChar(name)
  ) {
    return null
  }
  return name
}

export function normalizeDefaultSkills(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const item of raw) {
    const clean = normalizeSkillName(item)
    if (!clean || seen.has(clean)) continue
    seen.add(clean)
    out.push(clean)
    if (out.length >= SPACE_MAX_DEFAULT_SKILLS) break
  }
  return out
}

export function normalizeFolderRules(raw: unknown): SpaceFolderRule[] {
  if (!Array.isArray(raw)) return []
  const byPrefix = new Map<string, SpaceFolderRule>()
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const rec = item as { prefix?: unknown; role?: unknown; enabled?: unknown }
    const prefix = normalizeRelPosix(typeof rec.prefix === 'string' ? rec.prefix : '')
    if (!prefix || !isValidRole(rec.role)) continue
    const rule: SpaceFolderRule = {
      prefix,
      role: rec.role,
      ...(typeof rec.enabled === 'boolean' ? { enabled: rec.enabled } : {}),
    }
    byPrefix.set(prefix, rule)
  }
  return [...byPrefix.values()]
    .sort((a, b) => a.prefix.localeCompare(b.prefix))
    .slice(0, SPACE_MAX_FOLDER_RULES)
}

export function matchFolderRule(
  relPath: string,
  rules: readonly SpaceFolderRule[],
): SpaceFolderRule | undefined {
  let best: SpaceFolderRule | undefined
  for (const rule of rules) {
    if (relPath === rule.prefix || relPath.startsWith(`${rule.prefix}/`)) {
      if (!best || rule.prefix.length > best.prefix.length) {
        best = rule
      }
    }
  }
  return best
}

export function resolveEffectiveRole(
  relPath: string,
  manifest: Pick<SpaceManifest, 'roles' | 'folderRules'>,
): { role: SpaceFileRole; roleSource: 'file' | 'folder' | 'default'; matchedRule?: SpaceFolderRule } {
  const matched = matchFolderRule(relPath, manifest.folderRules ?? [])
  const explicit = manifest.roles[relPath]
  if (explicit && isValidRole(explicit)) {
    return {
      role: explicit,
      roleSource: 'file',
      ...(matched ? { matchedRule: matched } : {}),
    }
  }
  if (matched) {
    return {
      role: matched.role,
      roleSource: 'folder',
      matchedRule: matched,
    }
  }
  return {
    role: 'source',
    roleSource: 'default',
  }
}

export function resolveBaseEnabled(resolved: ReturnType<typeof resolveEffectiveRole>): boolean {
  if (resolved.roleSource === 'file' && resolved.role === 'archive') return false
  if (resolved.roleSource === 'file') return true
  if (resolved.matchedRule && resolved.matchedRule.enabled !== undefined) {
    return resolved.matchedRule.enabled
  }
  return resolved.role !== 'archive'
}

export function readSpaceManifest(folderPath: string): {
  manifest: SpaceManifest
  hasManifest: boolean
  warning?: string
} {
  const realFolder = realOrResolved(folderPath)
  const manifestPath = join(realFolder, NIDO_DIR, SPACE_MANIFEST_FILE)
  const fallback = (hasManifest: boolean, warning?: string) => ({
    manifest: {
      schemaVersion: SPACE_SCHEMA_VERSION as 1,
      excluded: [],
      roles: {},
      updatedAt: '',
    },
    hasManifest,
    ...(warning ? { warning } : {}),
  })

  if (!existsSync(manifestPath)) return fallback(false)
  if (!isSafeNidoChild(realFolder, SPACE_MANIFEST_FILE)) {
    return fallback(true, 'invalid-manifest')
  }

  let rawText: string
  try {
    const st = lstatSync(manifestPath)
    if (!st.isFile() || st.size > 1024 * 1024) return fallback(true, 'invalid-manifest')
    rawText = readFileSync(manifestPath, 'utf8')
  } catch {
    return fallback(true, 'invalid-manifest')
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(rawText)
  } catch {
    return fallback(true, 'invalid-manifest')
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return fallback(true, 'invalid-manifest')
  }
  const obj = parsed as Record<string, unknown>
  if (obj.schemaVersion !== SPACE_SCHEMA_VERSION) {
    return fallback(true, 'invalid-manifest')
  }

  const excludedSet = new Set<string>()
  if (Array.isArray(obj.excluded)) {
    for (const item of obj.excluded) {
      if (typeof item !== 'string') continue
      const rel = normalizeRelPosix(item)
      if (rel) excludedSet.add(rel)
    }
  }

  const includedSet = new Set<string>()
  if (Array.isArray(obj.included)) {
    for (const item of obj.included) {
      if (typeof item !== 'string') continue
      const rel = normalizeRelPosix(item)
      if (rel && !excludedSet.has(rel)) includedSet.add(rel)
    }
  }

  const roles: Record<string, SpaceFileRole> = {}
  if (obj.roles && typeof obj.roles === 'object' && !Array.isArray(obj.roles)) {
    for (const [k, v] of Object.entries(obj.roles as Record<string, unknown>)) {
      const rel = normalizeRelPosix(k)
      if (rel && isValidRole(v)) roles[rel] = v
    }
  }

  const folderRules = normalizeFolderRules(obj.folderRules)
  const defaultSkills = normalizeDefaultSkills(obj.defaultSkills)
  const cleanName =
    typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim().slice(0, 120) : undefined
  const preset = isValidPreset(obj.preset) ? obj.preset : undefined
  const updatedAt = typeof obj.updatedAt === 'string' ? obj.updatedAt : ''
  const included = [...includedSet].sort()

  return {
    manifest: {
      schemaVersion: 1,
      ...(cleanName ? { name: cleanName } : {}),
      ...(preset ? { preset } : {}),
      excluded: [...excludedSet].sort(),
      ...(included.length > 0 ? { included } : {}),
      roles,
      ...(folderRules.length > 0 ? { folderRules } : {}),
      ...(defaultSkills.length > 0 ? { defaultSkills } : {}),
      updatedAt,
    },
    hasManifest: true,
  }
}

export function readSpaceGuide(folderPath: string): {
  text: string
  path: string
  truncated: boolean
} {
  const realFolder = realOrResolved(folderPath)
  const guidePath = join(realFolder, NIDO_DIR, SPACE_GUIDE_FILE)
  if (!existsSync(guidePath) || !isSafeNidoChild(realFolder, SPACE_GUIDE_FILE)) {
    return { text: '', path: guidePath, truncated: false }
  }
  try {
    const st = lstatSync(guidePath)
    if (!st.isFile()) return { text: '', path: guidePath, truncated: false }
    const buf = readFileSync(guidePath)
    const truncated = buf.byteLength > SPACE_GUIDE_MAX_BYTES
    const text = (truncated ? buf.subarray(0, SPACE_GUIDE_MAX_BYTES) : buf).toString('utf8')
    return { text, path: guidePath, truncated }
  } catch {
    return { text: '', path: guidePath, truncated: false }
  }
}
