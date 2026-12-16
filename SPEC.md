# `.nido/` Local Space Specification (v1)

Status: **v1 (Stable)**  
License: **Apache-2.0**

## 1. Design Principles

1. **Non-destructive:** Initializing a Space never moves, renames, or modifies user documents.
2. **Sync-safe metadata only:** `.nido/` stores small, deterministic JSON/Markdown files with relative POSIX paths (`a/b.docx`). Full-text search indexes and caches MUST live outside synced directories.
3. **Code-enforced security boundaries:** Role labels (`source`, `template`, `output`, `archive`) and `.nido/guide.md` are never trusted as authorization overrides. Every write, rename, delete, or CLI execution MUST be authorized in host code via `evaluateSpaceWriteBoundary` / `assertSpaceWriteAllowed`.
4. **Graceful degradation:** Corrupt or sync-conflicted JSON files inside `.nido/` MUST fall back cleanly with a warning flag instead of crashing readers.

## 2. Directory Layout

All Space metadata lives directly inside `<spaceRoot>/.nido/`:

| File | Schema | Purpose | Max Size |
| :--- | :--- | :--- | :--- |
| `.nido/space.json` | `SpaceManifest` (`schemaVersion: 1`) | Space name, preset, folder rules, per-file role overrides, excluded/included lists, default skills | 1 MiB |
| `.nido/guide.md` | UTF-8 Markdown | Optional tone, terminology, and output instructions (never grants extra permissions) | 16 KiB |
| `.nido/checklist.json` | `SpaceChecklist` (`schemaVersion: 1`) | Verification requirements, status, blocking flags, evidence/draft relative links | 1 MiB |
| `.nido/lineage.json` | `SpaceLineage` (`schemaVersion: 1`) | Recorded SHA-256 content hashes, byte sizes, origin paths, and import timestamps | 2 MiB |

## 3. Roles & Visibility Semantics

Every non-hidden document inside a Space resolves to an effective `SpaceFileRole`:

- **`source`** (default): Authoritative reference material. Included in AI retrieval by default. **Strictly read-only.**
- **`template`**: Reusable form or layout blueprint. Included in AI retrieval by default. Optionally read-only for automated writers (`allowTemplates: false`).
- **`output`**: Active working drafts or generated deliverables. Included in AI retrieval by default. **Writable.**
- **`archive`**: Superseded or historical copies. **Excluded from AI retrieval by default** (can be explicitly opted in via `included`) and **strictly read-only.**

### Resolution Precedence
1. Explicit per-file entry in `manifest.roles[relPath]` (`roleSource: 'file'`)
2. Longest-matching segment-boundary prefix in `manifest.folderRules` (`roleSource: 'folder'`)
3. Default `'source'` (`roleSource: 'default'`)

Prefix matching enforces strict path-segment boundaries: rule `04_Archive` matches `04_Archive/old.docx` and does **not** match `04_Archive_extra/live.docx`.

## 4. Relative Path Normalization

All stored paths in `.nido/*.json` MUST be normalized POSIX relative paths:
- Forward slashes only (`/`), no leading `/` or Windows drive letters (`C:\`).
- No empty segments, `.`, `..`, or dot-prefixed segments (e.g., `.nido/...` is rejected).
- All disk operations verify containment inside the real path (`realpathSync.native`) of `spaceRoot` and `approvedRoots`.

## 5. Write-Boundary Policy

When a host checks `evaluateSpaceWriteBoundary(targetPath, approvedRoots, options)`:

1. Resolve `targetPath` via `realpathSync.native` (or nearest existing ancestor + remaining path segments for brand-new targets).
2. Reject writes escaping `approvedRoots` when `requireApprovedRoot: true`.
3. Locate nearest enclosing initialized Space (`<space>/.nido/space.json`).
4. Block **any** write inside `.nido/` (`reason: 'nido-metadata-protected'`).
5. Resolve effective role for `relPath`:
   - Existing or new file under `source` rule → block (`reason: 'readonly-source'`).
   - Existing or new file under `archive` rule → block (`reason: 'readonly-archive'`).
   - Existing or new file under `template` rule when `allowTemplates: false` → block (`reason: 'readonly-template'`).
   - New file directly under Space root with no matching folder rule (`roleSource: 'default'`) → allow (supports flat Spaces).
   - File under `output` rule → allow.
