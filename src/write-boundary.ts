import { existsSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import {
  isApprovedSpaceFolder,
  isSafeNidoChild,
  readSpaceManifest,
  resolveEffectiveRole,
} from './manifest.js'
import {
  isDirectorySafe,
  isInsideRoot,
  normalizeRelPosix,
  realOrResolved,
  resolveTargetWithRealAncestor,
} from './path-safety.js'
import {
  NIDO_DIR,
  SPACE_MANIFEST_FILE,
  type SpaceWriteBoundaryDecision,
  type SpaceWriteBoundaryOptions,
} from './types.js'

/**
 * Code-enforced write-boundary authorization check for Local Spaces.
 *
 * Enforced in host code (never delegated to prompts or guide.md):
 * - Blocks writes inside `.nido/` (both existing and non-existent files) to prevent
 *   manifest/guide/checklist/lineage tampering.
 * - Blocks overwriting existing `'source'` or `'archive'` files.
 * - Blocks creating NEW files inside folders governed by `'source'` or `'archive'`
 *   `folderRules` (preventing evidence fabrication or archive pollution).
 * - Optionally blocks writes to `'template'` files/folders when `allowTemplates: false`.
 * - Resolves nearest existing ancestor via `realpathSync.native` so symlinks cannot
 *   bypass root or folder-role checks.
 */
export function evaluateSpaceWriteBoundary(
  targetPath: string,
  approvedRoots: readonly string[],
  options: SpaceWriteBoundaryOptions = {},
): SpaceWriteBoundaryDecision {
  const resolved = resolveTargetWithRealAncestor(targetPath)
  if (!resolved) {
    return options.requireApprovedRoot
      ? { allowed: false, reason: 'outside-approved-roots' }
      : { allowed: true }
  }
  const { resolvedPath, existed } = resolved
  const insideApproved = approvedRoots.some((root) => root && isInsideRoot(root, resolvedPath))
  if (!insideApproved) {
    return options.requireApprovedRoot
      ? { allowed: false, reason: 'outside-approved-roots' }
      : { allowed: true }
  }

  let cursor = existed && isDirectorySafe(resolvedPath) ? resolvedPath : dirname(resolvedPath)
  while (true) {
    if (existsSync(cursor) && isApprovedSpaceFolder(cursor, approvedRoots)) {
      const manifestPath = join(cursor, NIDO_DIR, SPACE_MANIFEST_FILE)
      if (existsSync(manifestPath) && isSafeNidoChild(cursor, SPACE_MANIFEST_FILE)) {
        const realSpace = realOrResolved(cursor)
        if (!isInsideRoot(realSpace, resolvedPath)) {
          return { allowed: false, reason: 'symlink-escape', spaceFolderPath: realSpace }
        }
        const rawRel = relative(realSpace, resolvedPath).split(sep).join('/')
        const firstSeg = rawRel.split('/')[0] ?? ''
        if (firstSeg === NIDO_DIR || rawRel === NIDO_DIR) {
          return {
            allowed: false,
            reason: 'nido-metadata-protected',
            spaceFolderPath: realSpace,
            relPath: rawRel,
          }
        }
        const rel = normalizeRelPosix(rawRel)
        if (!rel) {
          return {
            allowed: false,
            reason: 'nido-metadata-protected',
            spaceFolderPath: realSpace,
            relPath: rawRel,
          }
        }
        const { manifest } = readSpaceManifest(realSpace)
        const resolvedRole = resolveEffectiveRole(rel, manifest)

        // New files created directly at Space root without a folderRule are allowed
        // (flat Spaces export Checklist.md / generated drafts at root); new files inside
        // an explicit source/archive/template folderRule obey that rule strictly.
        if (!existed && resolvedRole.roleSource === 'default') {
          return { allowed: true, spaceFolderPath: realSpace, relPath: rel, role: 'output' }
        }

        if (resolvedRole.role === 'source') {
          return {
            allowed: false,
            reason: 'readonly-source',
            spaceFolderPath: realSpace,
            relPath: rel,
            role: 'source',
          }
        }
        if (resolvedRole.role === 'archive') {
          return {
            allowed: false,
            reason: 'readonly-archive',
            spaceFolderPath: realSpace,
            relPath: rel,
            role: 'archive',
          }
        }
        if (resolvedRole.role === 'template' && options.allowTemplates === false) {
          return {
            allowed: false,
            reason: 'readonly-template',
            spaceFolderPath: realSpace,
            relPath: rel,
            role: 'template',
          }
        }
        return {
          allowed: true,
          spaceFolderPath: realSpace,
          relPath: rel,
          role: resolvedRole.role,
        }
      }
    }
    const parent = dirname(cursor)
    if (parent === cursor) break
    cursor = parent
  }

  return { allowed: true }
}

/** Throw a descriptive authorization error if writing to `targetPath` violates Space write boundaries. */
export function assertSpaceWriteAllowed(
  targetPath: string,
  approvedRoots: readonly string[],
  options: SpaceWriteBoundaryOptions = {},
): SpaceWriteBoundaryDecision {
  const decision = evaluateSpaceWriteBoundary(targetPath, approvedRoots, options)
  if (!decision.allowed) {
    throw new Error(
      `Space write blocked (${decision.reason ?? 'protected'}): ${decision.relPath ?? targetPath}`,
    )
  }
  return decision
}

/**
 * True when `targetPath` lies inside an initialized Space (`<space>/.nido/space.json`)
 * and targets a protected read-only location: existing `'source'`/`'archive'` files,
 * new files inside `'source'`/`'archive'` folder rules, or any `.nido/` metadata path.
 */
export function isProtectedSpaceSource(
  targetPath: string,
  approvedRoots: readonly string[],
): boolean {
  return !evaluateSpaceWriteBoundary(targetPath, approvedRoots, { allowTemplates: true }).allowed
}

/**
 * Return the preferred existing `'output'` subfolder for a structured Space (if configured
 * in `folderRules` and present on disk inside the Space root), else fall back to the Space root.
 */
export function resolveSpaceOutputDir(
  folderPath: string,
  approvedRoots: readonly string[],
): string {
  if (!isApprovedSpaceFolder(folderPath, approvedRoots)) return folderPath
  const realFolder = realOrResolved(folderPath)
  const { manifest } = readSpaceManifest(realFolder)
  for (const rule of manifest.folderRules ?? []) {
    if (rule.role !== 'output') continue
    const candidate = join(realFolder, ...rule.prefix.split('/'))
    if (isDirectorySafe(candidate) && isInsideRoot(realFolder, candidate)) {
      return realOrResolved(candidate)
    }
  }
  return realFolder
}
