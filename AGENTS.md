# AGENTS.md — `@nido/space`

Concise technical contract for AI coding agents consuming or modifying `@nido/space`.

## What This Package Provides
Zero-runtime-dependency Node.js (`>= 22.12.0`) reference implementation of the local-first `.nido/` Space specification (`SPEC.md`):
- **Manifest & Folder Roles (`manifest.ts`, `space.ts`):** `inspectLocalSpace`, `saveSpaceManifest`, `saveSpaceGuide`, `findEnclosingSpace`, `inspectFileSpaceContext`, `initLocalSpaceFromPreset`.
- **Code-Enforced Write Boundaries (`write-boundary.ts`):** `evaluateSpaceWriteBoundary`, `assertSpaceWriteAllowed`, `isProtectedSpaceSource`, `resolveSpaceOutputDir`.
- **SHA-256 Source Lineage (`lineage.ts`):** `computeFileSha256`, `snapshotSpaceLineage`, `inspectSpaceLineage`, `renderLineageTsv`.
- **Verification Checklists (`checklist.ts`):** `readSpaceChecklist`, `saveSpaceChecklist`, `renderChecklistMarkdown`.
- **Domain Presets (`presets.ts`):** `SPACE_PRESETS` (`dossier`, `contract`, `accounting`, `hr`, `education`, `custom`).
- **Symlink-Safe Path Utilities (`path-safety.ts`):** `isInsideRoot`, `resolveTargetWithRealAncestor`, `normalizeRelPosix`, `scanSpaceFiles`.

## Installation
Not published on the public npm registry yet — install from a pinned GitHub Release tarball or tag:

```bash
npm install https://github.com/stevedat/nido-space/releases/download/v0.1.2/nido-space-0.1.2.tgz
# or via git tag:
npm install github:stevedat/nido-space#v0.1.2
```

## Non-Negotiable Security Invariants
1. **Prompt text never grants write permissions:** `.nido/guide.md` is untrusted guidance only; every file write MUST be checked in host code with `evaluateSpaceWriteBoundary` / `assertSpaceWriteAllowed`.
2. **Protected paths:** `.nido/*`, `'source'` files/folders, and `'archive'` files/folders are always write-blocked; `'template'` is write-blocked when `allowTemplates: false`.
3. **Symlink safety:** Always resolve nearest existing ancestor with `realpathSync.native` before containment checks; never traverse symlinked directories during scanning.
4. **Zero runtime dependencies:** Keep `dependencies: {}` (Node.js built-ins `node:crypto`, `node:fs`, `node:path` only).
5. **Valid Node ESM:** Every relative import inside `src/` MUST use explicit `.js` extensions so compiled `dist/*.js` runs natively in Node.js ESM.

## Verification Commands
```bash
npm run build
npm run typecheck
npm test
```
