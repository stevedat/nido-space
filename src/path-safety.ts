import { existsSync, lstatSync, readdirSync, realpathSync, statSync } from 'node:fs'
import { basename, dirname, extname, isAbsolute, join, resolve, sep } from 'node:path'

/** Document extensions scanned by default inside a local Space. */
export const SPACE_FILE_EXTENSIONS: ReadonlySet<string> = new Set([
  'docx',
  'doc',
  'xlsx',
  'xlsm',
  'xls',
  'csv',
  'tsv',
  'ods',
  'ots',
  'pptx',
  'ppt',
  'odt',
  'ott',
  'hwpx',
  'hwp',
  'odp',
  'otp',
  'pdf',
  'md',
  'markdown',
  'txt',
  'json',
  'xml',
  'html',
  'htm',
])

const HIDDEN_DIR_NAMES = new Set(['node_modules', '__macosx'])
const HIDDEN_FILE_NAMES = new Set(['thumbs.db', 'desktop.ini'])
const ASSET_MANIFEST_MARKERS = ['.nidooffice-assets.json', '.genoffice-assets.json']

export interface ScannedSpaceFile {
  path: string
  mtimeMs: number
  sizeBytes: number
}

export interface SpaceScanResult {
  files: ScannedSpaceFile[]
  truncated: boolean
}

export interface SpaceScanOptions {
  maxDepth?: number
  maxFiles?: number
  /** Optional custom filename predicate; defaults to `isSupportedSpaceFile`. */
  isSupportedFile?: (name: string) => boolean
}

export function isSupportedSpaceFile(name: string): boolean {
  return SPACE_FILE_EXTENSIONS.has(extname(name).slice(1).toLowerCase())
}

/** Dotfiles (including `.nido/`), Office lock files (`~$`), OS junk, and app-owned asset folders stay hidden. */
export function isHiddenEntry(dir: string, name: string, isDir: boolean): boolean {
  if (name.startsWith('.') || name.startsWith('~$')) return true
  const lower = name.toLowerCase()
  if (isDir) {
    if (HIDDEN_DIR_NAMES.has(lower)) return true
    if (lower === 'assets' && ASSET_MANIFEST_MARKERS.some((m) => existsSync(join(dir, name, m)))) {
      return true
    }
    return false
  }
  return HIDDEN_FILE_NAMES.has(lower)
}

export function realOrResolved(target: string): string {
  try {
    return realpathSync.native(target)
  } catch {
    return resolve(target)
  }
}

const withTrailingSep = (dir: string): string => (dir.endsWith(sep) ? dir : dir + sep)

/**
 * True when `target` is equal to or strictly inside `root` after resolving symlinks.
 * For targets that do not exist yet, walks up to the nearest existing ancestor before
 * comparing real paths so symlink escapes cannot bypass containment checks.
 */
export function isInsideRoot(root: string, target: string): boolean {
  const realRoot = realOrResolved(root)
  let probe = resolve(target)
  const missing: string[] = []
  while (!existsSync(probe)) {
    const parent = dirname(probe)
    if (parent === probe) return false
    missing.unshift(basename(probe))
    probe = parent
  }
  const real = join(realOrResolved(probe), ...missing)
  return real === realRoot || real.startsWith(withTrailingSep(realRoot))
}

/**
 * Resolve `targetPath` even when the leaf file (or intermediate new directories)
 * does not exist yet: walk up to the nearest existing ancestor, resolve its real
 * path to defeat symlink escapes, then rejoin the non-existent tail segments.
 */
export function resolveTargetWithRealAncestor(targetPath: string): {
  resolvedPath: string
  existed: boolean
} | null {
  if (!targetPath || !isAbsolute(targetPath)) return null
  const lexical = resolve(targetPath)
  try {
    lstatSync(lexical)
    return { resolvedPath: realpathSync.native(lexical), existed: true }
  } catch {
    const tail: string[] = []
    let cursor = lexical
    while (true) {
      tail.unshift(basename(cursor))
      const parent = dirname(cursor)
      if (parent === cursor) return null
      cursor = parent
      try {
        const realParent = realpathSync.native(cursor)
        return { resolvedPath: join(realParent, ...tail), existed: false }
      } catch {
        // Keep walking up
      }
    }
  }
}

/**
 * Normalize a relative POSIX path inside a Space, rejecting absolute paths,
 * drive prefixes, `..` traversal, and dot-prefixed segments (including `.nido/`).
 */
export function normalizeRelPosix(rel: string): string | null {
  if (typeof rel !== 'string') return null
  const unix = rel.trim().replaceAll('\\', '/')
  if (!unix || unix.startsWith('/') || /^[A-Za-z]:/.test(unix)) return null
  const trimmed = unix.replace(/^(?:\.\/)+/, '').replace(/\/+$/, '')
  if (!trimmed || trimmed === '.') return null
  const parts = trimmed.split('/')
  if (parts.some((p) => !p || p === '.' || p === '..' || p.startsWith('.'))) return null
  return parts.join('/')
}

export function isDirectorySafe(target: string): boolean {
  try {
    return statSync(target).isDirectory()
  } catch {
    return false
  }
}

/**
 * Bounded, symlink-safe directory scanner for Space documents.
 * Symlinked directories are never traversed (`Dirent.isDirectory()` is false for symlinks).
 */
export function scanSpaceFiles(root: string, options: SpaceScanOptions = {}): SpaceScanResult {
  const maxDepth = options.maxDepth ?? 6
  const maxFiles = options.maxFiles ?? 500
  const isSupported = options.isSupportedFile ?? isSupportedSpaceFile
  const out: ScannedSpaceFile[] = []
  let truncated = false

  const walk = (dir: string, depth: number) => {
    if (depth > maxDepth) {
      truncated = true
      return
    }
    let dirents: import('node:fs').Dirent[]
    try {
      dirents = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const ent of dirents) {
      if (out.length >= maxFiles) {
        truncated = true
        return
      }
      const full = join(dir, ent.name)
      if (ent.isDirectory()) {
        if (!isHiddenEntry(dir, ent.name, true)) walk(full, depth + 1)
      } else if (ent.isFile() && isSupported(ent.name) && !isHiddenEntry(dir, ent.name, false)) {
        try {
          const st = statSync(full)
          if (st.isFile()) {
            out.push({ path: full, mtimeMs: st.mtimeMs, sizeBytes: st.size })
          }
        } catch {
          /* skip vanishing or unreadable files */
        }
      }
    }
  }

  walk(root, 0)
  return { files: out, truncated }
}
