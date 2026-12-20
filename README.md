# @nido/space

[![CI](https://github.com/stevedat/nido-space/actions/workflows/ci.yml/badge.svg)](https://github.com/stevedat/nido-space/actions/workflows/ci.yml)
[![License: Apache-2.0](https://img.shields.io/badge/License-Apache--2.0-blue.svg)](./LICENSE)
[![Node >=22.12](https://img.shields.io/badge/node-%3E%3D22.12.0-brightgreen.svg)](./package.json)

Local-first **`.nido/` Space** specification and zero-dependency Node.js engine shared across **[NidoOffice](https://office.nido-holdings.com)**, **NidoOS**, **NidoHub**, and **NidoAgent**.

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

## Installation

`@nido/space` is distributed as a standard ESM package (`dist/*.js` + `dist/*.d.ts`) with **zero runtime dependencies** (`Node >= 22.12.0`).

Install directly from a prebuilt GitHub Release tarball (no `git` or build step required, compatible with `npm ci --ignore-scripts` and Docker):

```bash
npm install https://github.com/stevedat/nido-space/releases/download/v0.1.2/nido-space-0.1.2.tgz
```

Or pin directly to a GitHub tag:

```bash
npm install github:stevedat/nido-space#v0.1.2
```

For AI coding agents working with this repository, see [AGENTS.md](./AGENTS.md).

Or develop / test locally:

```bash
git clone https://github.com/stevedat/nido-space.git
cd nido-space
npm ci
npm run typecheck && npm run build && npm test
```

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

## API Overview

| Area | Primary Exports | Purpose |
| :--- | :--- | :--- |
| **Space Inspection & Init** | `inspectLocalSpace`, `initLocalSpaceFromPreset`, `saveSpaceManifest`, `saveSpaceGuide`, `describeSpaceFolder` | Non-destructively initialize, inspect, and update `.nido/space.json` & `.nido/guide.md` |
| **Write-Boundary Guard** | `evaluateSpaceWriteBoundary`, `assertSpaceWriteAllowed`, `isProtectedSpaceSource`, `findEnclosingSpace` | Code-enforced protection for `source`, `archive`, `.nido/`, optional `template` locks, and symlink escapes |
| **SHA-256 Source Lineage** | `snapshotSpaceLineage`, `inspectSpaceLineage`, `computeFileSha256`, `readSpaceLineage`, `renderLineageTsv` | Content-hash freshness (`fresh`, `modified`, `missing`) with nanosecond `BigIntStats` memoization |
| **Verification Checklists** | `readSpaceChecklist`, `saveSpaceChecklist`, `renderChecklistMarkdown` | Structured requirements tracking (`ok`, `partial`, `missing`, `conflict`, `waiting_external`) with `blocking` flags |
| **Domain Presets** | `SPACE_PRESETS`, `isValidPreset` | Starter folder/role/guide scaffolds for `dossier`, `contract`, `accounting`, `hr`, `education`, and `custom` |
| **Path Safety (`@nido/space/path-safety`)** | `isInsideRoot`, `resolveTargetWithRealAncestor`, `normalizeRelPosix`, `scanSpaceFiles` | Symlink-safe containment checks and POSIX relative-path normalization |

## Domain Starter Presets

| Preset ID | Intended Workflow |
| :--- | :--- |
| `dossier` | Regulatory filings, licensing packages, and compliance submissions |
| `contract` | Contract drafting, redlines, appendices, and signed originals |
| `accounting` | Financial statements, ledgers, invoices, and reconciliation working papers |
| `hr` | Recruiting, employment contracts, onboarding records, and HR policies |
| `education` | Curricula, syllabi, timetables, and accreditation records |
| `custom` | Minimal clean layout (`01_Drafts`, `02_Templates`, `03_Sources`, `04_Archive`) |

## Documentation & Policies

- **Specification & Security Model:** [SPEC.md](./SPEC.md)
- **Vulnerability Disclosure:** [SECURITY.md](./SECURITY.md)
- **Contributing Guide:** [CONTRIBUTING.md](./CONTRIBUTING.md)
- **License & Attributions:** [LICENSE](./LICENSE) · [NOTICE](./NOTICE)

## Ecosystem

- **[NidoOffice](https://office.nido-holdings.com)** — Local-first AI office suite (`DOCX`, `XLSX`, `PPTX`, `PDF`, `Markdown`, `HTML`) using `@nido/space` for structured Spaces and agent write-boundary protection.
- **[nidooffice-mcp](https://github.com/stevedat/nidooffice-mcp)** — Open-source (MIT) MCP server for document automation.
