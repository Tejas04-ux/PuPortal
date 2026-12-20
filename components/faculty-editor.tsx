'use client'

import { useEffect, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react'
import { Camera, ChevronDown, Plus, Trash2, X } from 'lucide-react'
import { api, apiResponse, errorMessage, type Directory, type RecordDetail, type RecordRow, type StaffProfile } from '@/lib/accreditation-api'
import {
  ACCEPTED_FILES,
  FACULTY_PROFILE,
  FACULTY_PROGRAM,
  MAX_FILE_BYTES,
  MAX_PHOTO_BYTES,
  MAX_PROOFS,
  PROOF_TYPES,
  SPONSORING_BODIES,
  SUPPORT_TYPES,
  SUPPORT_TYPE_HINT,
  contentTypeFor,
  displayName,
  fileToBase64,
  formatBytes,
  type FacultyOption,
  type PersonName,
  type Proof,
  type ProofType,
  type ProfileRelated,
  type ProgramRelated,
} from '@/lib/faculty-api'
import type { RecordType } from './accreditation-dictionary'

type Props = {
  record: RecordType
  directory: Directory
  token: string
  staff: StaffProfile
  existing?: RecordDetail
  related?: ProfileRelated | ProgramRelated
  notice?: string
  onDirectoryChange?: () => Promise<unknown> | unknown
  onSaved: (id: string, warning?: string) => void
  onCancel: () => void
}

type ScopeRow = { school_id: number; department_id: number; programme_id: number; domain: string }
type FundingRow = { sponsoring_body: string; support_type: string; amount: string }
type Staged = { key: string; proof_type: ProofType; kind: 'file' | 'link'; url?: string; file?: File }

type ExpRow = { employer: string; role: string; from_date: string; to_date: string }

/** Fields that must be filled in (the * fields plus the ones the requirements call mandatory). */
const REQUIRED: Record<number, string[]> = {
  [FACULTY_PROFILE]: ['employee_id', 'gender', 'date_of_birth', 'designation', 'employment_type', 'cadre', 'employment_status',
    'university_approval_reference_number', 'joining_date', 'phd'],
  [FACULTY_PROGRAM]: ['program_title', 'type', 'role', 'location', 'key_learning_or_outcome'],
}
const LONG_TEXT = ['key_learning_or_outcome', 'additional_responsibilities']
const GENDERS = ['Male', 'Female', 'Other']
/** Restricted to read, but the person entering the profile may type them. */
const WRITE_ONLY = ['email', 'phone']

function Section({ n, title, hint, children }: { n: number; title: string; hint?: string; children: ReactNode }) {
  return (
    <details className="fac-card" open>
      <summary>
        <span className="fac-step">{n}</span>
        <span className="fac-card-title"><strong>{title}</strong>{hint && <small>{hint}</small>}</span>
        <ChevronDown size={18} className="fac-chevron" aria-hidden />
      </summary>
      <div className="fac-card-body">{children}</div>
    </details>
  )
}

const plainLabel = (label: string) => label.replace(/\s*\(.*\)\s*$/, '')

function asName(value: unknown): PersonName {
  if (value && typeof value === 'object') return value as PersonName
  return typeof value === 'string' && value ? { first: value } : {}
}

export function FacultyEditor({ record, directory, token, staff, existing, related, notice, onDirectoryChange, onSaved, onCancel }: Props) {
  const isProfile = record.id === FACULTY_PROFILE
  const isProgram = record.id === FACULTY_PROGRAM
  // For a new record the server decides on save; the person may only fill restricted fields their role allows.
  const canSeeRestricted = existing ? Boolean(existing.can_see_restricted) : true

  const columns = record.columns.flatMap((column, index) =>
    !column.restricted || canSeeRestricted || (isProfile && WRITE_ONLY.includes(column.key)) ? [{ ...column, label: record.fields[index] }] : [],
  )

  // ---- common fields
  const [year, setYear] = useState(existing?.academic_year_id ?? directory.years.find((y) => y.is_current)?.id ?? 0)
  const [school, setSchool] = useState(existing?.school_id ?? staff.school_id ?? 0)
  const [department, setDepartment] = useState(existing?.department_id ?? staff.department_id ?? 0)
  const [programme, setProgramme] = useState(existing?.programme_id ?? 0)
  const [proofLink, setProofLink] = useState(existing?.proof ?? '')
  const [remarks, setRemarks] = useState(existing?.remarks ?? '')

  // ---- module-specific scalar fields
  const [values, setValues] = useState<Record<string, string>>(() => {
    const out: Record<string, string> = {}
    for (const column of record.columns) {
      if (column.type === 'jsonb') continue
      const stored = existing?.details[column.key]
      out[column.key] = stored == null ? '' : column.type === 'boolean' ? (stored ? 'yes' : 'no') : String(stored)
    }
    return out
  })
  const [name, setName] = useState<PersonName>(() => asName(existing?.details.name))
  const setValue = (key: string, value: string) => setValues((current) => ({ ...current, [key]: value }))

  // ---- module 08 children
  const profileRelated = isProfile ? (related as ProfileRelated | undefined) : undefined
  const [specialisations, setSpecialisations] = useState<string[]>(profileRelated?.specialisations.length ? profileRelated.specialisations : [''])
  const [experience, setExperience] = useState<ExpRow[]>(
    (profileRelated?.previous_experience ?? []).map((e) => ({ ...e, to_date: e.to_date ?? '' })),
  )
  const [photoFile, setPhotoFile] = useState<File | null>(null)
  const [photoUrl, setPhotoUrl] = useState('')
  const [photoError, setPhotoError] = useState('')
  const hasPhoto = Boolean(profileRelated?.has_photo)
  useEffect(() => {
    if (!isProfile || !existing || !hasPhoto) return
    let url = ''
    apiResponse(`/api/records/${existing.id}/photo`, token).then((r) => r.blob()).then((blob) => { url = URL.createObjectURL(blob); setPhotoUrl(url) }).catch(() => {})
    return () => { if (url) URL.revokeObjectURL(url) }
  }, [isProfile, existing, hasPhoto, token])
  function pickPhoto(file: File | undefined) {
    if (!file) return
    setPhotoError('')
    if (!['image/png', 'image/jpeg'].includes(file.type)) return setPhotoError('Use a PNG or JPEG image.')
    if (file.size > MAX_PHOTO_BYTES) return setPhotoError('The photo must be 2 MB or smaller.')
    setPhotoFile(file)
    setPhotoUrl(URL.createObjectURL(file))
  }
  const [scopes, setScopes] = useState<ScopeRow[]>(
    (profileRelated?.guide_scopes ?? []).map((s) => ({ ...s, programme_id: s.programme_id ?? 0, domain: s.domain ?? '' })),
  )

  // ---- module 09 children
  const programRelated = isProgram ? (related as ProgramRelated | undefined) : undefined
  const [facultyOptions, setFacultyOptions] = useState<FacultyOption[]>([])
  const [facultyText, setFacultyText] = useState(String(existing?.details.faculty_name ?? ''))
  useEffect(() => {
    if (!isProgram) return
    api<{ items: FacultyOption[] }>('/api/faculty/profiles', token).then((r) => setFacultyOptions(r.items)).catch(() => {})
  }, [isProgram, token])
  const optionLabel = (o: FacultyOption) => `${displayName(o.name) || 'Unnamed'} — ${o.employee_id ?? 'no ID'}`
  function pickFaculty(text: string) {
    setFacultyText(text)
    const match = facultyOptions.find((o) => optionLabel(o) === text)
    setValues((current) => ({ ...current, faculty_name: match ? displayName(match.name) : text, faculty_employee_id: match?.employee_id ?? '' }))
  }
  const [funding, setFunding] = useState<FundingRow[]>(programRelated?.funding ?? [])
  const [keptProofs, setKeptProofs] = useState<Proof[]>(programRelated?.proofs ?? [])
  const [removedProofs, setRemovedProofs] = useState<number[]>([])
  const [staged, setStaged] = useState<Staged[]>([])
  const [proofType, setProofType] = useState<ProofType>('Certificate')
  const [proofKind, setProofKind] = useState<'file' | 'link'>('file')
  const [linkDraft, setLinkDraft] = useState('')
  const [proofError, setProofError] = useState('')

  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  // ---- quick add of a school / department / programme
  const [adding, setAdding] = useState<null | 'school' | 'department' | 'programme'>(null)
  const [newName, setNewName] = useState('')
  const [newLevel, setNewLevel] = useState('')
  const [addBusy, setAddBusy] = useState(false)
  const [addError, setAddError] = useState('')
  async function addMaster() {
    if (!adding) return
    setAddBusy(true)
    setAddError('')
    try {
      const name = newName.trim()
      const body = adding === 'school' ? { name } : adding === 'department' ? { school_id: school, name } : { department_id: department, name, level: newLevel || null }
      const created = await api<{ id: number }>(`/api/faculty/master/${adding}`, token, { method: 'POST', body: JSON.stringify(body) })
      await onDirectoryChange?.()
      if (adding === 'school') { setSchool(created.id); setDepartment(0); setProgramme(0) }
      if (adding === 'department') { setDepartment(created.id); setProgramme(0) }
      if (adding === 'programme') setProgramme(created.id)
      setAdding(null)
      setNewName('')
      setNewLevel('')
    } catch (reason) {
      setAddError(errorMessage(reason))
    } finally {
      setAddBusy(false)
    }
  }

  const hasPhd = values.phd === 'yes'
  const isGuide = hasPhd && values.recognised_phd_guide === 'yes'
  // Module 09: days are calculated from the dates; hours only apply to a one-day program.
  const startDate = values.start_date ?? ''
  const endDate = values.end_date ?? ''
  const singleDay = Boolean(startDate) && (!endDate || endDate === startDate)
  const days = !startDate ? null : !endDate ? 1 : Math.round((Date.parse(endDate) - Date.parse(startDate)) / 86_400_000) + 1
  const proofCount = keptProofs.length + staged.length

  // ------------------------------------------------------------------ proofs
  function addFiles(files: FileList | null) {
    if (!files?.length) return
    setProofError('')
    const next: Staged[] = []
    for (const file of Array.from(files)) {
      if (proofCount + next.length >= MAX_PROOFS) {
        setProofError(`A program can have at most ${MAX_PROOFS} proofs.`)
        break
      }
      if (!contentTypeFor(file)) {
        setProofError(`${file.name}: use a PDF, PNG, JPEG or text file.`)
        continue
      }
      if (file.size === 0 || file.size > MAX_FILE_BYTES) {
        setProofError(`${file.name}: files must be between 1 byte and 3 MB.`)
        continue
      }
      next.push({ key: `${Date.now()}-${file.name}-${next.length}`, proof_type: proofType, kind: 'file', file })
    }
    if (next.length) setStaged((current) => [...current, ...next])
  }

  function addLink() {
    setProofError('')
    const raw = linkDraft.trim()
    try {
      const url = new URL(raw)
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('bad')
    } catch {
      setProofError('Enter a full link that starts with http:// or https://')
      return
    }
    if (proofCount >= MAX_PROOFS) {
      setProofError(`A program can have at most ${MAX_PROOFS} proofs.`)
      return
    }
    setStaged((current) => [...current, { key: `${Date.now()}-link`, proof_type: proofType, kind: 'link', url: raw }])
    setLinkDraft('')
  }

  function onLinkKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter') {
      event.preventDefault()
      addLink()
    }
  }

  // ------------------------------------------------------------------ save
  function buildDetails() {
    const details: Record<string, unknown> = {}
    const forced: Record<string, unknown> = {}
    if (isProfile && !hasPhd) Object.assign(forced, { phd_university: null, phd_award_year: null, recognised_phd_guide: null })
    if (isProgram) {
      forced.number_of_days = days != null && days >= 1 ? days : null
      if (!singleDay) forced.number_of_hours = null
    }
    for (const column of columns) {
      const had = existing?.details[column.key] != null
      if (column.key in forced) {
        if (forced[column.key] != null) details[column.key] = forced[column.key]
        else if (had) details[column.key] = null
        continue
      }
      if (column.type === 'jsonb') {
        const parts = Object.fromEntries(Object.entries(name).filter(([, v]) => typeof v === 'string' && v.trim()).map(([k, v]) => [k, (v as string).trim()]))
        if (Object.keys(parts).length) details[column.key] = parts
        else if (had) details[column.key] = null
        continue
      }
      const raw = (values[column.key] ?? '').trim()
      if (!raw) {
        if (had) details[column.key] = null
        continue
      }
      if (column.type === 'boolean') details[column.key] = raw === 'yes'
      else if (column.type === 'integer' || column.type === 'smallint') details[column.key] = Number(raw)
      else details[column.key] = raw
    }
    return details
  }

  async function saveChildren(recordId: string) {
    if (isProfile) {
      if (photoFile) {
        await api(`/api/records/${recordId}/photo`, token, {
          method: 'PUT',
          body: JSON.stringify({ content_type: photoFile.type, content_base64: await fileToBase64(photoFile) }),
        })
      }
      await api(`/api/records/${recordId}/previous-experience`, token, {
        method: 'PUT',
        body: JSON.stringify({ items: experience.map((e) => ({ employer: e.employer.trim(), role: e.role.trim(), from_date: e.from_date, to_date: e.to_date || null })) }),
      })
      await api(`/api/records/${recordId}/specialisations`, token, {
        method: 'PUT',
        body: JSON.stringify({ items: specialisations.map((s) => s.trim()).filter(Boolean) }),
      })
      const items = isGuide
        ? scopes.map((s) => ({
            school_id: s.school_id,
            department_id: s.department_id,
            programme_id: s.programme_id || null,
            domain: s.domain.trim() || null,
          }))
        : []
      await api(`/api/records/${recordId}/guide-scopes`, token, { method: 'PUT', body: JSON.stringify({ items }) })
    }
    if (isProgram) {
      for (const id of removedProofs) await api(`/api/records/${recordId}/proofs/${id}`, token, { method: 'DELETE' })
      await api(`/api/records/${recordId}/funding`, token, {
        method: 'PUT',
        body: JSON.stringify({ items: funding.map((f) => ({ ...f, amount: f.amount.trim() })) }),
      })
      for (const proof of staged) {
        const body =
          proof.kind === 'link'
            ? { proof_type: proof.proof_type, kind: 'link', url: proof.url }
            : {
                proof_type: proof.proof_type,
                kind: 'file',
                filename: proof.file!.name,
                content_type: contentTypeFor(proof.file!),
                content_base64: await fileToBase64(proof.file!),
              }
        try {
          await api(`/api/records/${recordId}/proofs`, token, { method: 'POST', body: JSON.stringify(body) })
        } catch (reason) {
          throw new Error(`${proof.file?.name ?? proof.url}: ${errorMessage(reason)}`)
        }
      }
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    if (isProfile && !photoFile && !hasPhoto) {
      setPhotoError('A photo is required.')
      setError('Please add a photo of the faculty member.')
      return
    }
    if (isProfile && !specialisations.some((x) => x.trim())) return setError('Add at least one area of specialisation.')
    if (isProgram && facultyOptions.length > 0 && !values.faculty_employee_id) return setError('Choose the faculty member from the list so the program is linked to their profile.')
    if (isProgram && proofCount === 0) {
      setProofError('Add at least one proof (certificate, invitation, pictures or a video link).')
      return setError('At least one proof is required.')
    }
    if (isProgram && days != null && days < 1) return setError('The end date cannot be before the start date.')
    setPending(true)
    try {
      const payload: Record<string, unknown> = {
        academic_year_id: year,
        school_id: school,
        department_id: department,
        programme_id: programme || null,
        remarks: remarks.trim() || null,
        details: buildDetails(),
      }
      if (isProfile) payload.proof = proofLink.trim() || null
      const saved = existing
        ? await api<RecordRow>(`/api/records/${existing.id}`, token, { method: 'PATCH', body: JSON.stringify(payload) })
        : await api<RecordRow>('/api/records', token, { method: 'POST', body: JSON.stringify({ ...payload, type_id: record.id }) })
      try {
        await saveChildren(saved.id)
      } catch (reason) {
        // The draft exists now. Take the person to it so they can fix the rest instead of creating a duplicate.
        onSaved(saved.id, `The record was saved, but some details were not: ${errorMessage(reason)}`)
        return
      }
      onSaved(saved.id)
    } catch (reason) {
      setError(errorMessage(reason))
    } finally {
      setPending(false)
    }
  }

  // ------------------------------------------------------------------ render helpers
  const required = REQUIRED[record.id] ?? []
  const star = <b className="fac-req" aria-hidden="true"> *</b>

  function field(column: (typeof columns)[number]) {
    const key = column.key
    const needed = required.includes(key)
    if (column.type === 'jsonb') {
      return (
        <fieldset key={key} className="ops-wide fac-name">
          <legend>{plainLabel(column.label)}{star}</legend>
          <div className="fac-name-grid">
            {(['title', 'first', 'middle', 'last'] as const).map((part) => (
              <label key={part}>
                {part === 'first' ? 'First name' : part === 'last' ? 'Last name' : part === 'middle' ? 'Middle name' : 'Title'}
                <input
                  value={name[part] ?? ''}
                  maxLength={80}
                  required={part === 'first' || part === 'last'}
                  placeholder={part === 'title' ? 'Dr., Prof.' : undefined}
                  onChange={(e) => setName((current) => ({ ...current, [part]: e.target.value }))}
                />
              </label>
            ))}
          </div>
        </fieldset>
      )
    }
    // fields that only apply in some situations
    if (isProfile && !hasPhd && ['phd_university', 'phd_award_year', 'recognised_phd_guide'].includes(key)) return null
    if (isProgram && key === 'number_of_hours' && !singleDay) return null

    const label = (
      <>
        {plainLabel(column.label)}
        {needed && star}
        {column.restricted && <span> (restricted)</span>}
      </>
    )
    const value = values[key] ?? ''

    if (isProgram && key === 'faculty_name') {
      return (
        <label key={key} className="ops-wide">
          Faculty name{star}
          {facultyOptions.length > 0 ? (
            <>
              <input list="fac-faculty-options" required value={facultyText} placeholder="Start typing a name or employee ID…" autoComplete="off"
                onChange={(e) => pickFaculty(e.target.value)} />
              <datalist id="fac-faculty-options">{facultyOptions.map((o) => <option key={o.id} value={optionLabel(o)} />)}</datalist>
            </>
          ) : (
            <input required value={facultyText} onChange={(e) => pickFaculty(e.target.value)} />
          )}
          <span className="fac-hint">{values.faculty_employee_id ? 'Linked to the faculty profile.' : 'Pick a name from the suggestions to link the profile.'}</span>
        </label>
      )
    }
    if (isProgram && key === 'faculty_employee_id') {
      return <label key={key}>Employee ID<input readOnly value={value} placeholder="Filled in when you choose the faculty" /></label>
    }
    if (isProgram && key === 'number_of_days') {
      return (
        <label key={key}>Number of days
          <input readOnly value={days != null && days >= 1 ? String(days) : ''} placeholder="Calculated from the dates" />
        </label>
      )
    }

    if (key === 'gender' || column.options.length > 0 || column.type === 'boolean') {
      const base = column.type === 'boolean' ? [['yes', 'Yes'], ['no', 'No']] : (key === 'gender' ? GENDERS : column.options).map((o) => [o, o])
      const options = value && !base.some(([v]) => v === value) ? [...base, [value, value]] : base
      return (
        <label key={key}>
          {label}
          <select value={value} required={needed} onChange={(e) => setValue(key, e.target.value)}>
            <option value="">Select…</option>
            {options.map(([optionValue, text]) => <option key={optionValue} value={optionValue}>{text}</option>)}
          </select>
        </label>
      )
    }
    if (LONG_TEXT.includes(key)) {
      return (
        <label key={key} className="ops-wide">
          {label}
          <textarea rows={3} required={needed} maxLength={6000} value={value} onChange={(e) => setValue(key, e.target.value)} />
        </label>
      )
    }
    if (isProfile && (key === 'phone' || key === 'email')) {
      const hidden = Boolean(existing) && !existing?.can_see_restricted
      return (
        <label key={key}>
          {plainLabel(column.label)}
          <input
            type={key === 'phone' ? 'tel' : 'email'}
            value={value}
            inputMode={key === 'phone' ? 'numeric' : 'email'}
            pattern={key === 'phone' ? '[0-9]{10,12}' : undefined}
            minLength={key === 'phone' ? 10 : undefined}
            maxLength={key === 'phone' ? 12 : 200}
            title={key === 'phone' ? 'Enter 10 to 12 digits, numbers only' : undefined}
            placeholder={hidden ? 'Hidden for privacy. Type to replace.' : key === 'phone' ? '10 to 12 digits' : undefined}
            onChange={(e) => setValue(key, key === 'phone' ? e.target.value.replace(/\D/g, '') : e.target.value)}
          />
        </label>
      )
    }
    const inputType = column.type === 'date' ? 'date' : column.type === 'text' ? 'text' : 'number'
    return (
      <label key={key}>
        {label}
        <input
          type={inputType}
          value={value}
          required={needed}
          maxLength={column.type === 'text' ? 500 : undefined}
          min={isProgram && key === 'end_date' && startDate ? startDate : inputType === 'number' ? 0 : undefined}
          step={column.type.startsWith('numeric') ? 'any' : undefined}
          onChange={(e) => setValue(key, e.target.value)}
        />
      </label>
    )
  }
  const pick = (keys: string[]) => keys.map((k) => columns.find((c) => c.key === k)).filter((c): c is (typeof columns)[number] => Boolean(c)).map(field)

  const departmentsOf = (schoolId: number) => directory.departments.filter((d) => d.school_id === schoolId)
  const programmesOf = (departmentId: number) => directory.programmes.filter((p) => p.department_id === departmentId)
  const openSection = (event: FormEvent<HTMLFormElement>) => (event.target as HTMLElement).closest('details')?.setAttribute('open', '')

  const recordSection = (n: number) => (
    <Section n={n} title="Record details" hint="Academic year and where this record belongs">
      <div className="ops-fields">
        <label>
          Academic year{star}
          <select value={year || ''} required onChange={(e) => setYear(Number(e.target.value))}>
            <option value="">Select an academic year</option>
            {directory.years.map((y) => <option key={y.id} value={y.id}>{y.label}</option>)}
          </select>
        </label>
        <label>
          School{star}
          <select value={school || ''} required onChange={(e) => { setSchool(Number(e.target.value)); setDepartment(0); setProgramme(0) }}>
            <option value="">Select a school</option>
            {directory.schools.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        <label>
          Department{star}
          <select value={department || ''} required onChange={(e) => { setDepartment(Number(e.target.value)); setProgramme(0) }}>
            <option value="">Select a department</option>
            {departmentsOf(school).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        </label>
        <label>
          Programme <span>(optional)</span>
          <select value={programme || ''} onChange={(e) => setProgramme(Number(e.target.value))}>
            <option value="">No programme</option>
            {programmesOf(department).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <div className="ops-wide fac-quickadd">
          <span>Not in the list?</span>
          <button type="button" className="fac-chip" onClick={() => { setAdding('school'); setAddError('') }}><Plus size={13} /> Add school</button>
          <button type="button" className="fac-chip" disabled={!school} title={school ? undefined : 'Choose a school first'} onClick={() => { setAdding('department'); setAddError('') }}><Plus size={13} /> Add department</button>
          <button type="button" className="fac-chip" disabled={!department} title={department ? undefined : 'Choose a department first'} onClick={() => { setAdding('programme'); setAddError('') }}><Plus size={13} /> Add programme</button>
        </div>
        {adding && (
          <div className="ops-wide fac-quickadd-panel" role="group" aria-label={`Add ${adding}`}>
            <label>
              New {adding} name
              <input value={newName} maxLength={120} autoFocus onChange={(e) => setNewName(e.target.value)}
                placeholder={adding === 'department' ? `Added under ${directory.schools.find((x) => x.id === school)?.name ?? 'the chosen school'}` : adding === 'programme' ? `Added under ${directory.departments.find((x) => x.id === department)?.name ?? 'the chosen department'}` : 'e.g. School of Design'} />
            </label>
            {adding === 'programme' && (
              <label>Level <span>(optional)</span>
                <select value={newLevel} onChange={(e) => setNewLevel(e.target.value)}>
                  <option value="">Not specified</option>
                  {['UG', 'PG', 'PhD', 'Diploma'].map((l) => <option key={l}>{l}</option>)}
                </select>
              </label>
            )}
            <div className="ops-actions">
              <button type="button" className="action solid" disabled={addBusy || newName.trim().length < 2} onClick={() => void addMaster()}>{addBusy ? 'Adding…' : `Add ${adding}`}</button>
              <button type="button" className="action outline" onClick={() => { setAdding(null); setNewName('') }}>Cancel</button>
            </div>
            {addError && <p className="ops-error" role="alert">{addError}</p>}
          </div>
        )}
        {isProfile && (
          <label className="ops-wide">
            Proof link <span>(optional)</span>
            <input type="url" value={proofLink} maxLength={2048} placeholder="https://…" onChange={(e) => setProofLink(e.target.value)} />
          </label>
        )}
        <label className="ops-wide">
          Remarks <span>(optional)</span>
          <textarea rows={2} maxLength={6000} value={remarks} onChange={(e) => setRemarks(e.target.value)} />
        </label>
      </div>
    </Section>
  )

  return (
    <form className="schema-panel operations-card ops-form fac-form" onSubmit={save} onInvalidCapture={openSection}>
      <div className="fac-form-head">
        <h2>{existing ? `Edit ${record.name.toLowerCase()} draft` : `New ${record.name.toLowerCase()} record`}</h2>
        <p>
          {isProfile
            ? 'Work through the sections below. Fields marked * are required and appear in the records table.'
            : 'Choose the faculty member, then describe the program. Fields marked * are required and appear in the records table.'}
        </p>
      </div>

      {notice && <p className="ops-notice" role="status">{notice}</p>}

      {isProfile && (
        <>
          {recordSection(1)}

          <Section n={2} title="Personal details" hint="Identity and contact">
            <div className="fac-photo-row">
              <div className="fac-photo">
                {photoUrl ? <img src={photoUrl} alt="Faculty photo preview" /> : <Camera size={28} aria-hidden />}
              </div>
              <div className="fac-photo-actions">
                <label className="action outline fac-file">
                  <Camera size={15} /> {photoUrl ? 'Change photo' : 'Upload photo'}{star}
                  <input type="file" accept="image/png,image/jpeg" onChange={(e) => { pickPhoto(e.target.files?.[0]); e.target.value = '' }} />
                </label>
                <small>PNG or JPEG, up to 2 MB. A passport-style portrait works best.</small>
                {photoError && <p className="ops-error" role="alert">{photoError}</p>}
              </div>
            </div>
            <div className="ops-fields">
              {pick(['name', 'employee_id', 'gender', 'date_of_birth', 'email', 'phone'])}
            </div>
          </Section>

          <Section n={3} title="Employment" hint="Role, status and university approval">
            <div className="ops-fields">
              {pick(['designation', 'employment_type', 'cadre', 'employment_status', 'joining_date', 'date_of_last_promotion', 'leaving_date',
                'university_approval_status', 'university_approval_reference_number', 'additional_responsibilities'])}
            </div>
          </Section>

          <Section n={4} title="Experience" hint="Total years and previous employers">
            <div className="fac-triple">{pick(['teaching_experience', 'industry_experience', 'research_experience'])}</div>
            <h4 className="fac-sub">Previous experience <span>(optional)</span></h4>
            <div className="fac-rows">
              {experience.map((row, index) => {
                const update = (patch: Partial<ExpRow>) => setExperience((rows) => rows.map((r, i) => (i === index ? { ...r, ...patch } : r)))
                return (
                  <div className="fac-row fac-row-exp" key={index}>
                    <label>Employer<input required maxLength={200} value={row.employer} onChange={(e) => update({ employer: e.target.value })} /></label>
                    <label>Role<input required maxLength={200} value={row.role} onChange={(e) => update({ role: e.target.value })} /></label>
                    <label>From<input required type="date" value={row.from_date} onChange={(e) => update({ from_date: e.target.value })} /></label>
                    <label>To<input type="date" min={row.from_date || undefined} value={row.to_date} onChange={(e) => update({ to_date: e.target.value })} /></label>
                    <button type="button" className="fac-icon" aria-label={`Remove previous experience ${index + 1}`}
                      onClick={() => setExperience((rows) => rows.filter((_, i) => i !== index))}><Trash2 size={15} /></button>
                  </div>
                )
              })}
            </div>
            <button type="button" className="action outline fac-add" disabled={experience.length >= 20}
              onClick={() => setExperience((rows) => [...rows, { employer: '', role: '', from_date: '', to_date: '' }])}><Plus size={15} /> Add previous employer</button>
          </Section>

          <Section n={5} title="PhD and research guidance" hint="Shown only when the faculty member holds a PhD">
            <div className="ops-fields">{pick(['phd', 'phd_university', 'phd_award_year', 'recognised_phd_guide', 'number_of_research_scholars_registered'])}</div>
            {isGuide && (
              <>
                <h4 className="fac-sub">PhD guide: school, department and programme</h4>
                <div className="fac-rows">
                  {scopes.map((scope, index) => {
                    const update = (patch: Partial<ScopeRow>) => setScopes((rows) => rows.map((r, i) => (i === index ? { ...r, ...patch } : r)))
                    return (
                      <div className="fac-row fac-row-scope" key={index}>
                        <label>School
                          <select required value={scope.school_id || ''} onChange={(e) => update({ school_id: Number(e.target.value), department_id: 0, programme_id: 0 })}>
                            <option value="">Select</option>
                            {directory.schools.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                          </select>
                        </label>
                        <label>Department
                          <select required value={scope.department_id || ''} onChange={(e) => update({ department_id: Number(e.target.value), programme_id: 0 })}>
                            <option value="">Select</option>
                            {departmentsOf(scope.school_id).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                          </select>
                        </label>
                        <label>Programme <span>(optional)</span>
                          <select value={scope.programme_id || ''} onChange={(e) => update({ programme_id: Number(e.target.value) })}>
                            <option value="">Any programme</option>
                            {programmesOf(scope.department_id).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                          </select>
                        </label>
                        <label>Domain <span>(optional)</span>
                          <input value={scope.domain} maxLength={200} onChange={(e) => update({ domain: e.target.value })} />
                        </label>
                        <button type="button" className="fac-icon" aria-label={`Remove guide scope ${index + 1}`}
                          onClick={() => setScopes((rows) => rows.filter((_, i) => i !== index))}><Trash2 size={15} /></button>
                      </div>
                    )
                  })}
                </div>
                <button type="button" className="action outline fac-add" disabled={scopes.length >= 40}
                  onClick={() => setScopes((rows) => [...rows, { school_id: school, department_id: 0, programme_id: 0, domain: '' }])}>
                  <Plus size={15} /> Add school / department
                </button>
              </>
            )}
          </Section>

          <Section n={6} title="Specialisation and research profiles">
            <h4 className="fac-sub">Areas of specialisation{star}</h4>
            <div className="fac-rows">
              {specialisations.map((text, index) => (
                <div className="fac-row fac-row-single" key={index}>
                  <input
                    aria-label={`Specialisation ${index + 1}`}
                    value={text}
                    maxLength={200}
                    required={index === 0}
                    placeholder="e.g. Machine learning"
                    onChange={(e) => setSpecialisations((rows) => rows.map((r, i) => (i === index ? e.target.value : r)))}
                  />
                  <button type="button" className="fac-icon" aria-label={`Remove specialisation ${index + 1}`} disabled={specialisations.length === 1 && !text}
                    onClick={() => setSpecialisations((rows) => (rows.length > 1 ? rows.filter((_, i) => i !== index) : ['']))}><Trash2 size={15} /></button>
                </div>
              ))}
            </div>
            <button type="button" className="action outline fac-add" disabled={specialisations.length >= 30}
              onClick={() => setSpecialisations((rows) => [...rows, ''])}><Plus size={15} /> Add another</button>
            <h4 className="fac-sub">Research profile IDs <span>(optional)</span></h4>
            <div className="fac-triple">{pick(['orcid_id', 'scopus_id', 'google_scholar_id'])}</div>
          </Section>
        </>
      )}

      {isProgram && (
        <>
          {recordSection(1)}

          <Section n={2} title="Faculty and program" hint="Who attended and what the program was">
            <div className="ops-fields">{pick(['faculty_name', 'faculty_employee_id', 'program_title', 'type', 'role', 'organised_by', 'location', 'mode', 'level'])}</div>
          </Section>

          <Section n={3} title="Schedule" hint="Days are calculated; hours apply to one-day programs">
            <div className="ops-fields">{pick(['start_date', 'end_date', 'number_of_days', 'number_of_hours', 'program_website_or_brochure_link'])}</div>
          </Section>

          <Section n={4} title="Funding" hint="Who paid for it">
            <div className="ops-fields">{pick(['funded_by_the_organiser', 'financial_support_given'])}</div>
            <h4 className="fac-sub">Funding support details <span>(optional)</span></h4>
            <p className="fac-hint">{SUPPORT_TYPE_HINT}</p>
            <div className="fac-rows">
              {funding.map((row, index) => {
                const update = (patch: Partial<FundingRow>) => setFunding((rows) => rows.map((r, i) => (i === index ? { ...r, ...patch } : r)))
                return (
                  <div className="fac-row fac-row-funding" key={index}>
                    <label>Sponsoring body
                      <select required value={row.sponsoring_body} onChange={(e) => update({ sponsoring_body: e.target.value })}>
                        <option value="">Select</option>
                        {SPONSORING_BODIES.map((o) => <option key={o}>{o}</option>)}
                      </select>
                    </label>
                    <label>Support type
                      <select required value={row.support_type} onChange={(e) => update({ support_type: e.target.value })}>
                        <option value="">Select</option>
                        {[...SUPPORT_TYPES, ...(row.support_type && !(SUPPORT_TYPES as readonly string[]).includes(row.support_type) ? [row.support_type] : [])].map((o) => <option key={o}>{o}</option>)}
                      </select>
                    </label>
                    <label>Amount (₹)
                      <input required type="number" min={0} step="0.01" value={row.amount} onChange={(e) => update({ amount: e.target.value })} />
                    </label>
                    <button type="button" className="fac-icon" aria-label={`Remove funding row ${index + 1}`}
                      onClick={() => setFunding((rows) => rows.filter((_, i) => i !== index))}><Trash2 size={15} /></button>
                  </div>
                )
              })}
            </div>
            <button type="button" className="action outline fac-add" disabled={funding.length >= 20}
              onClick={() => setFunding((rows) => [...rows, { sponsoring_body: '', support_type: '', amount: '' }])}>
              <Plus size={15} /> Add funding
            </button>
          </Section>

          <Section n={5} title="Outcome and proofs" hint="What was learned, and evidence of attendance">
            <div className="ops-fields">{pick(['key_learning_or_outcome'])}</div>
            <h4 className="fac-sub">Proofs{star} <span>({proofCount} of {MAX_PROOFS}) certificate, invitation, pictures, video link</span></h4>
            {(keptProofs.length > 0 || staged.length > 0) && (
              <ul className="fac-proofs">
                {keptProofs.map((proof) => (
                  <li key={proof.id}>
                    <strong>{proof.proof_type}</strong>
                    <span>{proof.kind === 'file' ? `${proof.filename} · ${formatBytes(proof.size)}` : proof.url}</span>
                    <button type="button" className="fac-icon" aria-label={`Remove ${proof.filename ?? proof.url}`}
                      onClick={() => { setKeptProofs((rows) => rows.filter((r) => r.id !== proof.id)); setRemovedProofs((ids) => [...ids, proof.id]) }}><X size={15} /></button>
                  </li>
                ))}
                {staged.map((proof) => (
                  <li key={proof.key} className="fac-proof-new">
                    <strong>{proof.proof_type}</strong>
                    <span>{proof.kind === 'file' ? `${proof.file!.name} · ${formatBytes(proof.file!.size)}` : proof.url} <em>(will upload on save)</em></span>
                    <button type="button" className="fac-icon" aria-label={`Remove ${proof.file?.name ?? proof.url}`}
                      onClick={() => setStaged((rows) => rows.filter((r) => r.key !== proof.key))}><X size={15} /></button>
                  </li>
                ))}
              </ul>
            )}
            <div className="fac-add-proof">
              <label>Proof type
                <select value={proofType} onChange={(e) => setProofType(e.target.value as ProofType)}>
                  {PROOF_TYPES.map((o) => <option key={o}>{o}</option>)}
                </select>
              </label>
              <label>Add as
                <select value={proofKind} onChange={(e) => setProofKind(e.target.value as 'file' | 'link')}>
                  <option value="file">Files</option>
                  <option value="link">Link (e.g. YouTube)</option>
                </select>
              </label>
              {proofKind === 'file' ? (
                <label>Choose files <span>(PDF, PNG, JPEG or text, up to 3 MB each)</span>
                  <input type="file" multiple accept={ACCEPTED_FILES} disabled={proofCount >= MAX_PROOFS}
                    onChange={(e) => { addFiles(e.target.files); e.target.value = '' }} />
                </label>
              ) : (
                <label>Link
                  <span className="fac-inline">
                    <input type="url" value={linkDraft} placeholder="https://…" maxLength={2048} onChange={(e) => setLinkDraft(e.target.value)} onKeyDown={onLinkKey} />
                    <button type="button" className="action outline" onClick={addLink} disabled={!linkDraft.trim() || proofCount >= MAX_PROOFS}>Add link</button>
                  </span>
                </label>
              )}
            </div>
            {proofError && <p className="ops-error" role="alert">{proofError}</p>}
          </Section>
        </>
      )}

      {!directory.years.length && <p role="status">An administrator must add an academic year, school and department before records can be saved.</p>}
      {error && <p className="ops-error" role="alert">{error}</p>}
      <div className="ops-actions fac-actions">
        <button className="action solid" disabled={pending || !directory.years.length}>{pending ? 'Saving…' : 'Save draft'}</button>
        <button type="button" className="action outline" onClick={onCancel}>Cancel</button>
        <span className="fac-hint"><b className="fac-req">*</b> required</span>
      </div>
    </form>
  )
}
