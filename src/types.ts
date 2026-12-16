export const NIDO_DIR = '.nido'
export const SPACE_MANIFEST_FILE = 'space.json'
export const SPACE_GUIDE_FILE = 'guide.md'
export const SPACE_CHECKLIST_FILE = 'checklist.json'
export const SPACE_LINEAGE_FILE = 'lineage.json'
export const SPACE_SCHEMA_VERSION = 1
export const SPACE_GUIDE_MAX_BYTES = 16 * 1024
export const SPACE_MAX_FILES = 500
export const SPACE_MAX_DEPTH = 6
export const SPACE_MAX_FOLDER_RULES = 100
export const SPACE_MAX_DEFAULT_SKILLS = 10
export const SPACE_MAX_CHECKLIST_ITEMS = 200
export const SPACE_MAX_LINEAGE_ENTRIES = 1000

export type SpaceFileRole = 'source' | 'template' | 'output' | 'archive'

export type SpacePresetId = 'custom' | 'dossier' | 'contract' | 'accounting' | 'hr' | 'education'

export type SpaceChecklistStatus = 'ok' | 'partial' | 'missing' | 'conflict' | 'waiting_external'

export interface SpaceFolderRule {
  prefix: string
  role: SpaceFileRole
  enabled?: boolean
}

export interface SpaceChecklistItem {
  id: string
  requirement: string
  status: SpaceChecklistStatus
  blocking: boolean
  evidenceRefs: string[]
  draftRefs: string[]
  note: string
  updatedAt: string
}

export interface SpaceChecklist {
  schemaVersion: 1
  title?: string
  items: SpaceChecklistItem[]
  updatedAt: string
}

export interface SpaceLineageEntry {
  relPath: string
  originPath?: string
  pageRange?: string
  sha256: string
  sizeBytes: number
  importedAt: string
  note?: string
}

export interface SpaceLineage {
  schemaVersion: 1
  entries: SpaceLineageEntry[]
  updatedAt: string
}

export interface SpaceLineageStatus extends SpaceLineageEntry {
  currentSha256?: string
  state: 'fresh' | 'modified' | 'missing'
}

export interface SpacePresetInfo {
  id: SpacePresetId
  folders: string[]
  folderRules: SpaceFolderRule[]
  starterGuide: string
  starterChecklistItems: Array<{
    id: string
    requirement: string
    status: SpaceChecklistStatus
    blocking: boolean
    note: string
  }>
}

export interface FileSpaceContext {
  spaceFolderPath: string
  spaceName: string
  relPath: string
  role: SpaceFileRole
  roleSource: 'file' | 'folder' | 'default'
  enabled: boolean
  blockingCount: number
  linkedChecklistItems: Array<{
    id: string
    requirement: string
    status: SpaceChecklistStatus
    blocking: boolean
  }>
}

export interface DetectedSpace {
  folderPath: string
  name: string
  hasManifest: boolean
  hasGuide: boolean
}

export type KbScope =
  | { kind: 'starred' }
  | { kind: 'none' }
  | { kind: 'folder'; folderPath: string }

export interface SpaceManifest {
  schemaVersion: 1
  name?: string
  preset?: SpacePresetId
  excluded: string[]
  included?: string[]
  roles: Record<string, SpaceFileRole>
  folderRules?: SpaceFolderRule[]
  defaultSkills?: string[]
  updatedAt: string
}

export interface SpaceManifestPatch {
  name?: string
  preset?: SpacePresetId
  excluded?: string[]
  included?: string[]
  roles?: Record<string, SpaceFileRole>
  folderRules?: SpaceFolderRule[]
  defaultSkills?: string[]
}

export interface SpaceFileEntry {
  path: string
  relPath: string
  name: string
  folder: string
  folderPath: string
  ext: string
  sizeBytes: number
  role: SpaceFileRole
  roleSource: 'file' | 'folder' | 'default'
  enabled: boolean
}

export interface LocalSpaceSnapshot {
  folderPath: string
  name: string
  preset?: SpacePresetId
  hasManifest: boolean
  manifestWarning?: string
  guideText: string
  guidePath: string
  guideTruncated: boolean
  files: SpaceFileEntry[]
  folderRules: SpaceFolderRule[]
  excluded: string[]
  included: string[]
  defaultSkills: string[]
  checklistCount: number
  blockingCount: number
  truncated: boolean
}

export interface SpaceFolderOption {
  path: string
  name: string
  hasSpace: boolean
  isRoot: boolean
}

export type SpaceWriteBlockReason =
  | 'outside-approved-roots'
  | 'symlink-escape'
  | 'nido-metadata-protected'
  | 'readonly-source'
  | 'readonly-archive'
  | 'readonly-template'

export interface SpaceWriteBoundaryDecision {
  allowed: boolean
  reason?: SpaceWriteBlockReason
  spaceFolderPath?: string
  relPath?: string
  role?: SpaceFileRole
}

export interface SpaceWriteBoundaryOptions {
  /** Allow writing to files/folders with role `'template'` (default: true for backward compatibility). */
  allowTemplates?: boolean
  /** Require targetPath to sit inside `approvedRoots` even when outside any initialized Space (default: false). */
  requireApprovedRoot?: boolean
}

export type AtomicWriter = (path: string, data: Buffer) => Promise<void> | void
