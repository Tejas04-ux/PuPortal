import type { RecordRow } from './accreditation-api'

/** Module ids in lib/catalog.json */
export const FACULTY_PROFILE = 8
export const FACULTY_PROGRAM = 9
export const isFacultyModule = (id: number | null | undefined) => id === FACULTY_PROFILE || id === FACULTY_PROGRAM

// These lists mirror backend/faculty.py and database/faculty.sql. Change all three together.
export const PROOF_TYPES = ['Certificate', 'Brochure', 'Invitation', 'Sanction Letter', 'Funding Proof', 'Other'] as const
export const SPONSORING_BODIES = ['Institution', 'AICTE', 'University', 'Other'] as const
export const SUPPORT_TYPES = ['Registration fee', 'Travel', 'Accommodation', 'Complete support'] as const
export const SUPPORT_TYPE_HINT = 'Complete support = everything (travel, stay, food, registration) was covered by the providing institution.'

export const MAX_PROOFS = 10
export const MAX_FILE_BYTES = 3 * 1024 * 1024
export const ACCEPTED_FILES = '.pdf,.png,.jpg,.jpeg,.txt'

export type ProofType = (typeof PROOF_TYPES)[number]

export type GuideScope = { school_id: number; department_id: number; programme_id: number | null; domain: string | null }
export type Funding = { sponsoring_body: string; support_type: string; amount: string }
export type Proof = {
  id: number
  proof_type: ProofType
  kind: 'file' | 'link'
  url: string | null
  filename: string | null
  content_type: string | null
  size: number | null
  added_on: string
}

export type PreviousExperience = { employer: string; role: string; from_date: string; to_date: string | null }
export type ProfileRelated = { specialisations: string[]; guide_scopes: GuideScope[]; previous_experience: PreviousExperience[]; has_photo: boolean }
export type FacultyOption = { id: string; employee_id: string | null; name: unknown }

export const MAX_PHOTO_BYTES = 2 * 1024 * 1024
export type ProgramRelated = { proofs: Proof[]; funding: Funding[] }

export type ListItem = RecordRow & { summary: Record<string, unknown> & { specialisations?: string[]; proof_count?: number } }
export type ListResponse = { items: ListItem[]; has_more: boolean }

const MIME_BY_EXTENSION: Record<string, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  txt: 'text/plain',
}

/** The browser's own file.type is unreliable (empty for some files), so go by extension. The server checks the bytes. */
export function contentTypeFor(file: File): string | null {
  const extension = file.name.split('.').pop()?.toLowerCase() ?? ''
  return MIME_BY_EXTENSION[extension] ?? null
}

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error(`Could not read ${file.name}.`))
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
    reader.readAsDataURL(file)
  })
}

export function formatBytes(size: number | null) {
  if (size == null) return ''
  return size < 1024 * 1024 ? `${Math.max(1, Math.round(size / 1024))} KB` : `${(size / 1024 / 1024).toFixed(1)} MB`
}

export type PersonName = { title?: string; first?: string; middle?: string; last?: string }

/** The Name field is stored as {title, first, middle, last}; older data may be a plain string. */
export function displayName(value: unknown): string {
  if (!value) return ''
  if (typeof value === 'string') return value
  const name = value as PersonName
  return [name.title, name.first, name.middle, name.last].filter(Boolean).join(' ')
}
