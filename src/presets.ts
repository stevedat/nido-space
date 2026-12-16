import type { SpacePresetId, SpacePresetInfo } from './types.js'

export const SPACE_PRESETS: readonly SpacePresetInfo[] = [
  {
    id: 'dossier',
    folders: [
      '00_Kiem_tra_truoc_khi_nop',
      '01_Van_ban_cho_ky',
      '02_Ho_so_chuyen_mon',
      '03_Minh_chung',
      '04_Ban_cu_tham_khao',
    ],
    folderRules: [
      { prefix: '00_Kiem_tra_truoc_khi_nop', role: 'output' },
      { prefix: '01_Van_ban_cho_ky', role: 'output' },
      { prefix: '02_Ho_so_chuyen_mon', role: 'output' },
      { prefix: '03_Minh_chung', role: 'source' },
      { prefix: '04_Ban_cu_tham_khao', role: 'archive' },
    ],
    starterGuide: [
      '# Submission Dossier Guide',
      '- Keep signed/official evidence untouched inside `03_Minh_chung/` (read-only).',
      '- Put superseded versions inside `04_Ban_cu_tham_khao/` (archived and hidden from AI by default).',
      '- Write working drafts awaiting review or signature into `01_Van_ban_cho_ky/` and `02_Ho_so_chuyen_mon/`.',
      '- Reconcile all totals, identifiers, dates, and entity names against primary evidence before finalizing.',
    ].join('\n'),
    starterChecklistItems: [
      {
        id: 'legal-standing',
        requirement: 'Legal entity & official permits verified',
        status: 'missing',
        blocking: true,
        note: 'Attach current registration and authority approvals in 03_Minh_chung/.',
      },
      {
        id: 'numeric-reconciliation',
        requirement: 'Totals & schedules reconciled across drafts and tables',
        status: 'partial',
        blocking: true,
        note: 'Cross-check table sums against cover application and explanations.',
      },
      {
        id: 'sign-off',
        requirement: 'Final drafts reviewed and signed',
        status: 'waiting_external',
        blocking: true,
        note: 'Complete all blocking items before final signature and export.',
      },
    ],
  },
  {
    id: 'contract',
    folders: ['01_Du_thao', '02_Mau_noi_bo', '03_Tai_lieu_doi_tac', '04_Ban_cu'],
    folderRules: [
      { prefix: '01_Du_thao', role: 'output' },
      { prefix: '02_Mau_noi_bo', role: 'template' },
      { prefix: '03_Tai_lieu_doi_tac', role: 'source' },
      { prefix: '04_Ban_cu', role: 'archive' },
    ],
    starterGuide: [
      '# Contract Review Guide',
      '- Compare counterparty drafts (`03_Tai_lieu_doi_tac/`) against standard clauses in `02_Mau_noi_bo/`.',
      '- Flag payment, penalty, liability cap, termination, and signatory authority deviations.',
      '- Save redlines and final drafts into `01_Du_thao/`; move superseded iterations to `04_Ban_cu/`.',
    ].join('\n'),
    starterChecklistItems: [
      {
        id: 'parties-authority',
        requirement: 'Party legal names, tax IDs, and signatory authority verified',
        status: 'missing',
        blocking: true,
        note: '',
      },
      {
        id: 'commercial-terms',
        requirement: 'Pricing, payment schedule, and SLA clauses reconciled',
        status: 'partial',
        blocking: true,
        note: '',
      },
    ],
  },
  {
    id: 'accounting',
    folders: ['01_Bao_cao', '02_Bang_ke', '03_Chung_tu_hoa_don', '04_Ky_truoc'],
    folderRules: [
      { prefix: '01_Bao_cao', role: 'output' },
      { prefix: '02_Bang_ke', role: 'output' },
      { prefix: '03_Chung_tu_hoa_don', role: 'source' },
      { prefix: '04_Ky_truoc', role: 'archive' },
    ],
    starterGuide: [
      '# Accounting Reconciliation Guide',
      '- Store original invoices, bank statements, and receipts in `03_Chung_tu_hoa_don/` (read-only).',
      '- Reconcile spreadsheet totals in `02_Bang_ke/` against summary reports in `01_Bao_cao/`.',
      '- Verify tax IDs, invoice numbers, VAT rates, and payment dates; archive closed periods in `04_Ky_truoc/`.',
    ].join('\n'),
    starterChecklistItems: [
      {
        id: 'voucher-coverage',
        requirement: 'All reported expenses backed by valid invoices/receipts',
        status: 'missing',
        blocking: true,
        note: '',
      },
      {
        id: 'totals-match',
        requirement: 'Schedule totals match summary report and bank statement',
        status: 'partial',
        blocking: true,
        note: '',
      },
    ],
  },
  {
    id: 'hr',
    folders: ['01_Hop_dong_cho_ky', '02_Bieu_mau', '03_Ho_so_goc', '04_Ban_cu'],
    folderRules: [
      { prefix: '01_Hop_dong_cho_ky', role: 'output' },
      { prefix: '02_Bieu_mau', role: 'template' },
      { prefix: '03_Ho_so_goc', role: 'source' },
      { prefix: '04_Ban_cu', role: 'archive' },
    ],
    starterGuide: [
      '# HR Personnel Dossier Guide',
      '- Keep IDs, resumes, diplomas, and certificates untouched in `03_Ho_so_goc/` (read-only).',
      '- Verify exact names, degree majors, and certificate validity dates against staff rosters.',
      '- Draft contracts and appointment decisions in `01_Hop_dong_cho_ky/` using `02_Bieu_mau/`.',
    ].join('\n'),
    starterChecklistItems: [
      {
        id: 'identity-degrees',
        requirement: 'IDs, resumes, and exact diploma majors verified against roster',
        status: 'missing',
        blocking: true,
        note: '',
      },
      {
        id: 'required-certs',
        requirement: 'Mandatory professional/pedagogy certificates complete',
        status: 'missing',
        blocking: true,
        note: '',
      },
    ],
  },
  {
    id: 'education',
    folders: [
      '01_Giao_an_Ke_hoach',
      '02_Bieu_mau_Chuan',
      '03_Tai_lieu_Hoc_lieu',
      '04_Nam_hoc_cu',
    ],
    folderRules: [
      { prefix: '01_Giao_an_Ke_hoach', role: 'output' },
      { prefix: '02_Bieu_mau_Chuan', role: 'template' },
      { prefix: '03_Tai_lieu_Hoc_lieu', role: 'source' },
      { prefix: '04_Nam_hoc_cu', role: 'archive' },
    ],
    starterGuide: [
      '# Education & Curriculum Guide',
      '- Keep official syllabi, textbooks, and regulatory circulars untouched in `03_Tai_lieu_Hoc_lieu/` (read-only).',
      '- Reuse lesson plan and rubric templates from `02_Bieu_mau_Chuan/`.',
      '- Save active lesson plans, schedules, and reports in `01_Giao_an_Ke_hoach/`; archive prior terms in `04_Nam_hoc_cu/`.',
      '- Reconcile total periods, course counts, assessment rubrics, and learning objectives against official source documents.',
    ].join('\n'),
    starterChecklistItems: [
      {
        id: 'curriculum-hours',
        requirement: 'Course counts and total teaching periods reconciled against syllabus',
        status: 'partial',
        blocking: true,
        note: 'Verify sum of periods across all modules matches program overview.',
      },
      {
        id: 'source-materials',
        requirement: 'Official textbooks, circulars, and reference materials attached',
        status: 'missing',
        blocking: true,
        note: 'Place authoritative source documents in 03_Tai_lieu_Hoc_lieu/.',
      },
      {
        id: 'assessment-alignment',
        requirement: 'Lesson objectives and assessment rubrics aligned',
        status: 'missing',
        blocking: false,
        note: '',
      },
    ],
  },
  {
    id: 'custom',
    folders: [],
    folderRules: [],
    starterGuide: '',
    starterChecklistItems: [],
  },
]

export function isValidPreset(value: unknown): value is SpacePresetId {
  return (
    value === 'custom' ||
    value === 'dossier' ||
    value === 'contract' ||
    value === 'accounting' ||
    value === 'hr' ||
    value === 'education'
  )
}
