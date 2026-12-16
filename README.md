# @nido/space

Local-first **`.nido/` Space** specification and zero-dependency Node.js engine shared across **NidoOffice**, **NidoOS**, **NidoHub**, and **NidoAgent**.

Licensed under **Apache-2.0** (`Copyright 2026 Nido Holdings`).

## Why `.nido/` Space?

When people work with folders of real-world documents (regulatory dossiers, contracts, accounting reconciliations, HR files, curricula) alongside AI agents, three things regularly go wrong:

1. **Unclear source vs. draft boundaries:** Agents accidentally overwrite primary evidence or cite superseded historical versions.
2. **Stale references:** Source PDFs/spreadsheets change on disk, silently invalidating drafts built from earlier versions.
3. **Sync conflicts:** Putting SQLite indexes inside synced folders corrupts databases across devices.

`@nido/space` solves this with small, versioned, relative-path metadata files inside `.nido/` while keeping all derived search indexes outside synced folders:

```text
my-project/
├── .nido/
│   ├── space.json      # Schema v1 manifest: folder rules, per-file roles, archive/exclusion flags, default skills
│   ├── guide.md        # Optional style & workflow guide (max 16 KB; never grants extra file permissions)
│   ├── checklist.json  # Structured verification checklist with blocking items & evidence/draft refs
│   └── lineage.json    # SHA-256 content hashes of source & template files for freshness verification
├── 01_Drafts/          # role: output   (writable working drafts)
├── 02_Templates/       # role: template (reusable forms/templates)
├── 03_Evidence/        # role: source   (strictly read-only primary evidence)
└── 04_Archive/         # role: archive  (read-only and hidden from AI retrieval by default)
```

## Core Capabilities

- **Zero runtime dependencies:** Pure Node.js (`node:crypto`, `node:fs`, `node:path`), no Electron or database coupling.
- **Code-enforced write boundaries (`evaluateSpaceWriteBoundary` / `assertSpaceWriteAllowed`):**
  - Blocks overwrites of existing `source` and `archive` files.
  - Blocks creating **new** files inside `source` or `archive` folder rules.
  - Blocks any write inside `.nido/` metadata paths (existing or non-existent).
  - Optionally locks `template` files/folders (`allowTemplates: false`).
  - Resolves real paths via nearest existing ancestor (`realpathSync.native`) to prevent symlink escapes even on non-existent targets.
- **SHA-256 Content-Hash Lineage (`snapshotSpaceLineage` / `inspectSpaceLineage`):**
  - Detects `fresh`, `modified`, and `missing` sources using SHA-256 content hashes.
  - Uses nanosecond-precision `BigIntStats` (`ino`, `size`, `mtimeNs`, `ctimeNs`) in-memory memoization so repeated checks avoid re-hashing unchanged large PDFs.
- **Domain Starter Presets (`initLocalSpaceFromPreset`):**
  - Non-destructive scaffolds for `dossier`, `contract`, `accounting`, `hr`, `education`, and `custom`.
- **Verification Checklists (`readSpaceChecklist` / `saveSpaceChecklist` / `renderChecklistMarkdown`):**
  - Tracks `ok | partial | missing | conflict | waiting_external` requirements with `blocking` flags and file references.

## Quick Start

```ts
import { writeFile } from 'node:fs/promises'
import {
  assertSpaceWriteAllowed,
  initLocalSpaceFromPreset,
  inspectLocalSpace,
  inspectSpaceLineage,
  snapshotSpaceLineage,
} from '@nido/space'

const approvedRoots = ['/Users/me/Documents']
const spaceDir = '/Users/me/Documents/2026-Dossier'
const writeAtomic = async (filePath: string, data: Buffer) => {
  await writeFile(filePath, data)
}

await initLocalSpaceFromPreset(
  spaceDir,
  approvedRoots,
  { preset: 'dossier', createSubfolders: true },
  writeAtomic,
)

const snapshot = inspectLocalSpace(spaceDir, approvedRoots)
console.log(snapshot.name, snapshot.files.length)

// Snapshot SHA-256 hashes of all source & template files
await snapshotSpaceLineage(spaceDir, approvedRoots, writeAtomic)
const freshness = inspectSpaceLineage(spaceDir, approvedRoots)
console.log(freshness.summary) // { fresh, modified, missing }

// Enforce write-boundary in main process / tool executor (throws on source/archive/.nido writes)
assertSpaceWriteAllowed(`${spaceDir}/01_Van_ban_cho_ky/draft.docx`, approvedRoots, {
  allowTemplates: false,
})
```

See [SPEC.md](./SPEC.md) for the full `.nido/` schema v1 specification and security model.
