import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  assertSpaceWriteAllowed,
  computeFileSha256,
  evaluateSpaceWriteBoundary,
  findEnclosingSpace,
  initLocalSpaceFromPreset,
  inspectFileSpaceContext,
  inspectLocalSpace,
  inspectSpaceLineage,
  isApprovedSpaceFolder,
  isInsideRoot,
  isProtectedSpaceSource,
  listSpaceFolderOptions,
  NIDO_DIR,
  normalizeRelPosix,
  parseKbScope,
  readSpaceChecklist,
  renderChecklistMarkdown,
  renderLineageTsv,
  resolveSpaceOutputDir,
  saveSpaceChecklist,
  saveSpaceGuide,
  saveSpaceManifest,
  snapshotSpaceLineage,
  SPACE_CHECKLIST_FILE,
  SPACE_GUIDE_FILE,
  SPACE_GUIDE_MAX_BYTES,
  SPACE_MANIFEST_FILE,
  SPACE_PRESETS,
  type AtomicWriter,
} from '../src/index'

const writeAtomic: AtomicWriter = async (target, data) => {
  await writeFile(target, data)
}

describe('@nido/space standalone core', () => {
  let root: string
  let approvedRoot: string
  let outsideDir: string

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'nido-space-pkg-'))
    approvedRoot = join(root, 'approved')
    outsideDir = join(root, 'outside')
    await mkdir(approvedRoot, { recursive: true })
    await mkdir(outsideDir, { recursive: true })
  })

  afterEach(() => rm(root, { recursive: true, force: true }))

  it('normalizes relative POSIX paths and blocks traversal, absolute paths, and .nido internals', () => {
    expect(normalizeRelPosix('./reports/q1.docx')).toBe('reports/q1.docx')
    expect(normalizeRelPosix('folder\\a.docx')).toBe('folder/a.docx')
    expect(normalizeRelPosix('../secret.docx')).toBeNull()
    expect(normalizeRelPosix('a/../b.docx')).toBeNull()
    expect(normalizeRelPosix('/etc/passwd')).toBeNull()
    expect(normalizeRelPosix('C:\\docs\\a.docx')).toBeNull()
    expect(normalizeRelPosix('.nido/space.json')).toBeNull()
    expect(normalizeRelPosix('sub/.nido/guide.md')).toBeNull()
    expect(parseKbScope(undefined)).toEqual({ kind: 'starred' })
    expect(parseKbScope({ kind: 'none' })).toEqual({ kind: 'none' })
    expect(parseKbScope({ kind: 'folder', folderPath: '/work' })).toEqual({
      kind: 'folder',
      folderPath: '/work',
    })
  })

  it('enforces symlink-safe root containment for both existing and non-existent targets', async () => {
    const insideDir = join(approvedRoot, 'case-a')
    await mkdir(insideDir, { recursive: true })
    const escapedLink = join(approvedRoot, 'escaped-link')
    await symlink(outsideDir, escapedLink, 'dir')

    expect(isInsideRoot(approvedRoot, insideDir)).toBe(true)
    expect(isInsideRoot(approvedRoot, join(insideDir, 'new-sub', 'draft.docx'))).toBe(true)
    expect(isInsideRoot(approvedRoot, outsideDir)).toBe(false)
    expect(isInsideRoot(approvedRoot, escapedLink)).toBe(false)
    expect(isInsideRoot(approvedRoot, join(escapedLink, 'new-file.docx'))).toBe(false)
    expect(isApprovedSpaceFolder(insideDir, [approvedRoot])).toBe(true)
    expect(isApprovedSpaceFolder(escapedLink, [approvedRoot])).toBe(false)
  })

  it('initializes all domain presets non-destructively and enforces folder rules', async () => {
    expect(SPACE_PRESETS.map((p) => p.id)).toEqual([
      'dossier',
      'contract',
      'accounting',
      'hr',
      'education',
      'custom',
    ])

    const spaceDir = join(approvedRoot, 'edu-2026')
    await mkdir(spaceDir, { recursive: true })
    const existing = join(spaceDir, 'overview.md')
    await writeFile(existing, 'keep untouched')

    const snap = await initLocalSpaceFromPreset(
      spaceDir,
      [approvedRoot],
      { preset: 'education', name: 'Curriculum 2026', createSubfolders: true },
      writeAtomic,
    )
    expect(snap.name).toBe('Curriculum 2026')
    expect(snap.preset).toBe('education')
    expect(snap.hasManifest).toBe(true)
    expect(snap.guideText).toContain('03_Tai_lieu_Hoc_lieu')
    expect(snap.checklistCount).toBeGreaterThan(0)
    expect(await readFile(existing, 'utf8')).toBe('keep untouched')

    const outDir = resolveSpaceOutputDir(spaceDir, [approvedRoot])
    expect(outDir.endsWith('01_Giao_an_Ke_hoach')).toBe(true)
  })

  it('blocks writes to source, archive, .nido, templates (when disallowed), and symlink escapes', async () => {
    const spaceDir = join(approvedRoot, 'guarded-space')
    await mkdir(spaceDir, { recursive: true })
    await initLocalSpaceFromPreset(
      spaceDir,
      [approvedRoot],
      { preset: 'contract', createSubfolders: true },
      writeAtomic,
    )

    const existingSource = join(spaceDir, '03_Tai_lieu_doi_tac', 'partner.pdf')
    await writeFile(existingSource, 'signed contract')

    expect(evaluateSpaceWriteBoundary(existingSource, [approvedRoot])).toMatchObject({
      allowed: false,
      reason: 'readonly-source',
    })
    expect(
      evaluateSpaceWriteBoundary(join(spaceDir, '03_Tai_lieu_doi_tac', 'brand-new.pdf'), [approvedRoot]),
    ).toMatchObject({ allowed: false, reason: 'readonly-source' })
    expect(
      evaluateSpaceWriteBoundary(join(spaceDir, '04_Ban_cu', 'old-copy.docx'), [approvedRoot]),
    ).toMatchObject({ allowed: false, reason: 'readonly-archive' })
    expect(
      evaluateSpaceWriteBoundary(join(spaceDir, NIDO_DIR, 'injected.json'), [approvedRoot]),
    ).toMatchObject({ allowed: false, reason: 'nido-metadata-protected' })
    expect(
      evaluateSpaceWriteBoundary(join(spaceDir, '02_Mau_noi_bo', 'tpl.docx'), [approvedRoot], {
        allowTemplates: false,
      }),
    ).toMatchObject({ allowed: false, reason: 'readonly-template' })
    expect(() =>
      assertSpaceWriteAllowed(join(spaceDir, '02_Mau_noi_bo', 'tpl.docx'), [approvedRoot], {
        allowTemplates: false,
      }),
    ).toThrow(/readonly-template/)

    expect(
      evaluateSpaceWriteBoundary(join(spaceDir, '01_Du_thao', 'v2.docx'), [approvedRoot], {
        allowTemplates: false,
      }),
    ).toMatchObject({ allowed: true, role: 'output' })
    expect(isProtectedSpaceSource(existingSource, [approvedRoot])).toBe(true)
    expect(isProtectedSpaceSource(join(spaceDir, '01_Du_thao', 'v2.docx'), [approvedRoot])).toBe(false)

    const escapeLink = join(spaceDir, '01_Du_thao', 'escape')
    await symlink(outsideDir, escapeLink, 'dir')
    expect(
      evaluateSpaceWriteBoundary(join(escapeLink, 'pwn.docx'), [approvedRoot], {
        requireApprovedRoot: true,
      }),
    ).toMatchObject({ allowed: false, reason: 'outside-approved-roots' })
  })

  it('tracks SHA-256 lineage freshness, invalidates cache on modification, and exports TSV/Markdown', async () => {
    const spaceDir = join(approvedRoot, 'lineage-case')
    await mkdir(join(spaceDir, '01_Drafts'), { recursive: true })
    await mkdir(join(spaceDir, '03_Evidence'), { recursive: true })

    const evA = join(spaceDir, '03_Evidence', 'permit.md')
    const evB = join(spaceDir, '03_Evidence', 'roster.md')
    const draft = join(spaceDir, '01_Drafts', 'summary.md')
    await writeFile(evA, 'Permit v1')
    await writeFile(evB, 'Roster v1')
    await writeFile(draft, 'Draft')

    await saveSpaceManifest(
      spaceDir,
      [approvedRoot],
      {
        name: 'Lineage Case',
        folderRules: [
          { prefix: '01_Drafts', role: 'output' },
          { prefix: '03_Evidence', role: 'source' },
        ],
      },
      writeAtomic,
    )

    const h1 = computeFileSha256(evA)
    const initial = await snapshotSpaceLineage(spaceDir, [approvedRoot], writeAtomic)
    expect(initial.summary).toEqual({ fresh: 2, modified: 0, missing: 0 })

    // Same-length modification must invalidate stat-memoized SHA-256 cache cleanly
    await writeFile(evA, 'Permit v2')
    const h2 = computeFileSha256(evA)
    expect(h2).not.toBe(h1)

    await rm(evB)
    const updated = inspectSpaceLineage(spaceDir, [approvedRoot])
    expect(updated.summary).toEqual({ fresh: 0, modified: 1, missing: 1 })
    expect(renderLineageTsv(updated.entries)).toContain('03_Evidence/permit.md')

    const savedChecklist = await saveSpaceChecklist(
      spaceDir,
      [approvedRoot],
      {
        title: 'Audit Checklist',
        items: [
          {
            id: 'c1',
            requirement: 'Verify permit',
            status: 'missing',
            blocking: true,
            evidenceRefs: ['03_Evidence/permit.md'],
            draftRefs: ['01_Drafts/summary.md'],
          },
        ],
      },
      writeAtomic,
    )
    expect(renderChecklistMarkdown(savedChecklist.checklist, 'Lineage Case')).toContain(
      'Open blocking items: **1**',
    )

    const ctx = inspectFileSpaceContext(draft, [approvedRoot])
    expect(ctx).toMatchObject({ spaceName: 'Lineage Case', role: 'output', blockingCount: 1 })
    expect(findEnclosingSpace(draft, [approvedRoot])?.name).toBe('Lineage Case')
    expect(listSpaceFolderOptions([approvedRoot]).some((o) => o.name === 'Lineage Case' && o.hasSpace)).toBe(true)
  })

  it('degrades gracefully on corrupt JSON and enforces guide size & symlink guards', async () => {
    const spaceDir = join(approvedRoot, 'corrupt-case')
    await mkdir(join(spaceDir, NIDO_DIR), { recursive: true })
    await writeFile(join(spaceDir, 'note.md'), '# hi')
    await writeFile(join(spaceDir, NIDO_DIR, SPACE_MANIFEST_FILE), '{broken')
    await writeFile(join(spaceDir, NIDO_DIR, SPACE_CHECKLIST_FILE), '{broken')

    const snap = inspectLocalSpace(spaceDir, [approvedRoot])
    expect(snap.manifestWarning).toBe('invalid-manifest')
    expect(snap.files.map((f) => f.relPath)).toEqual(['note.md'])
    expect(readSpaceChecklist(spaceDir).warning).toBe('invalid-checklist')

    await expect(
      saveSpaceGuide(spaceDir, [approvedRoot], 'x'.repeat(SPACE_GUIDE_MAX_BYTES + 1), writeAtomic),
    ).rejects.toThrow(/exceeds/)

    const ext = join(outsideDir, 'evil.md')
    await writeFile(ext, 'evil')
    await symlink(ext, join(spaceDir, NIDO_DIR, SPACE_GUIDE_FILE))
    await expect(saveSpaceGuide(spaceDir, [approvedRoot], 'ok', writeAtomic)).rejects.toThrow(
      /symlink/,
    )
  })
})
