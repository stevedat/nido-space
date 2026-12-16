import { existsSync, lstatSync, readFileSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { isApprovedSpaceFolder, isSafeNidoChild } from './manifest.js'
import { isInsideRoot, normalizeRelPosix, realOrResolved } from './path-safety.js'
import {
  NIDO_DIR,
  SPACE_CHECKLIST_FILE,
  SPACE_MAX_CHECKLIST_ITEMS,
  SPACE_SCHEMA_VERSION,
  type AtomicWriter,
  type SpaceChecklist,
  type SpaceChecklistItem,
  type SpaceChecklistStatus,
} from './types.js'

function isValidChecklistStatus(value: unknown): value is SpaceChecklistStatus {
  return (
    value === 'ok' ||
    value === 'partial' ||
    value === 'missing' ||
    value === 'conflict' ||
    value === 'waiting_external'
  )
}

function normalizeRelArray(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const item of raw) {
    if (typeof item !== 'string') continue
    const rel = normalizeRelPosix(item)
    if (!rel || seen.has(rel)) continue
    seen.add(rel)
    out.push(rel)
  }
  return out
}

function normalizeChecklistItems(raw: unknown): SpaceChecklistItem[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: SpaceChecklistItem[] = []
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i]
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const rec = item as Record<string, unknown>
    const requirement =
      typeof rec.requirement === 'string' ? rec.requirement.trim().slice(0, 300) : ''
    if (!requirement) continue
    const rawId =
      typeof rec.id === 'string' && rec.id.trim()
        ? rec.id.trim().slice(0, 80)
        : `item-${i + 1}`
    const id = seen.has(rawId) ? `${rawId}-${i + 1}` : rawId
    seen.add(id)
    out.push({
      id,
      requirement,
      status: isValidChecklistStatus(rec.status) ? rec.status : 'missing',
      blocking: rec.blocking === true,
      evidenceRefs: normalizeRelArray(rec.evidenceRefs),
      draftRefs: normalizeRelArray(rec.draftRefs),
      note: typeof rec.note === 'string' ? rec.note.trim().slice(0, 1000) : '',
      updatedAt: typeof rec.updatedAt === 'string' ? rec.updatedAt : '',
    })
    if (out.length >= SPACE_MAX_CHECKLIST_ITEMS) break
  }
  return out
}

export function readSpaceChecklist(folderPath: string): {
  checklist: SpaceChecklist
  hasChecklist: boolean
  warning?: string
} {
  const realFolder = realOrResolved(folderPath)
  const checklistPath = join(realFolder, NIDO_DIR, SPACE_CHECKLIST_FILE)
  const empty = (hasChecklist: boolean, warning?: string) => ({
    checklist: { schemaVersion: 1 as const, items: [], updatedAt: '' },
    hasChecklist,
    ...(warning ? { warning } : {}),
  })
  if (!existsSync(checklistPath)) return empty(false)
  if (!isSafeNidoChild(realFolder, SPACE_CHECKLIST_FILE)) {
    return empty(true, 'invalid-checklist')
  }
  let rawText: string
  try {
    const st = lstatSync(checklistPath)
    if (!st.isFile() || st.size > 1024 * 1024) return empty(true, 'invalid-checklist')
    rawText = readFileSync(checklistPath, 'utf8')
  } catch {
    return empty(true, 'invalid-checklist')
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(rawText)
  } catch {
    return empty(true, 'invalid-checklist')
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return empty(true, 'invalid-checklist')
  }
  const obj = parsed as Record<string, unknown>
  if (obj.schemaVersion !== SPACE_SCHEMA_VERSION) {
    return empty(true, 'invalid-checklist')
  }
  const title =
    typeof obj.title === 'string' && obj.title.trim() ? obj.title.trim().slice(0, 160) : undefined
  return {
    checklist: {
      schemaVersion: 1,
      ...(title ? { title } : {}),
      items: normalizeChecklistItems(obj.items),
      updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : '',
    },
    hasChecklist: true,
  }
}

export async function saveSpaceChecklist(
  folderPath: string,
  approvedRoots: readonly string[],
  input: { title?: string; items: readonly Partial<SpaceChecklistItem>[] },
  writeAtomic: AtomicWriter,
): Promise<{ checklist: SpaceChecklist; hasChecklist: boolean }> {
  if (!isApprovedSpaceFolder(folderPath, approvedRoots)) {
    throw new Error('space folder is outside approved roots')
  }
  const realFolder = realOrResolved(folderPath)
  const nidoDir = join(realFolder, NIDO_DIR)
  const checklistPath = join(nidoDir, SPACE_CHECKLIST_FILE)
  if (!isInsideRoot(realFolder, nidoDir)) {
    throw new Error('invalid .nido directory symlink')
  }
  if (existsSync(checklistPath) && !isInsideRoot(realFolder, checklistPath)) {
    throw new Error('invalid space checklist symlink')
  }
  const now = new Date().toISOString()
  const items = normalizeChecklistItems(input.items).map((item) => ({
    ...item,
    updatedAt: item.updatedAt || now,
  }))
  const title =
    typeof input.title === 'string' && input.title.trim()
      ? input.title.trim().slice(0, 160)
      : undefined
  const next: SpaceChecklist = {
    schemaVersion: 1,
    ...(title ? { title } : {}),
    items,
    updatedAt: now,
  }
  await mkdir(nidoDir, { recursive: true })
  await writeAtomic(checklistPath, Buffer.from(`${JSON.stringify(next, null, 2)}\n`, 'utf8'))
  return { checklist: next, hasChecklist: true }
}

export function renderChecklistMarkdown(checklist: SpaceChecklist, spaceName: string): string {
  const title = checklist.title || `Verification Checklist — ${spaceName}`
  const blockingOpen = checklist.items.filter((i) => i.blocking && i.status !== 'ok').length
  const lines = [
    `# ${title}`,
    '',
    `Updated: ${checklist.updatedAt || new Date().toISOString()} · Open blocking items: **${blockingOpen}**`,
    '',
    '| Requirement | Status | Blocking | Evidence | Drafts | Notes |',
    '|---|---|---|---|---|---|',
  ]
  for (const item of checklist.items) {
    const esc = (s: string) => s.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ')
    lines.push(
      `| ${esc(item.requirement)} | ${item.status} | ${item.blocking ? 'Yes' : 'No'} | ${esc(item.evidenceRefs.join(', '))} | ${esc(item.draftRefs.join(', '))} | ${esc(item.note)} |`,
    )
  }
  return `${lines.join('\n')}\n`
}
