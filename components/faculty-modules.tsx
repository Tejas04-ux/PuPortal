'use client'

import { useEffect, useState, type FormEvent } from 'react'
import useSWR from 'swr'
import { ArrowDownToLine, ArrowLeft, ExternalLink, FileText, LockKeyhole, Plus } from 'lucide-react'
import {
  api,
  apiResponse,
  downloadFile,
  errorMessage,
  type Directory,
  type RecordDetail,
  type StaffProfile,
} from '@/lib/accreditation-api'
import {
  FACULTY_PROFILE,
  FACULTY_PROGRAM,
  displayName,
  formatBytes,
  type ListResponse,
  type ProfileRelated,
  type ProgramRelated,
} from '@/lib/faculty-api'
import type { RecordType } from './accreditation-dictionary'
import { FacultyEditor } from './faculty-editor'

type View = { mode: 'list' } | { mode: 'new' } | { mode: 'detail'; id: string } | { mode: 'edit'; id: string }

const plainLabel = (label: string) => label.replace(/\s*\(.*\)\s*$/, '')

type Props = {
  record: RecordType
  categoryName?: string
  token: string
  staff: StaffProfile
}

/**
 * Modules 08 and 09, wired to the real API (/api/records, /api/faculty and the child endpoints in backend/faculty.py).
 * Used instead of the generic ModuleView when a real staff member is signed in.
 */
export function FacultyModuleView({ record, categoryName = 'Faculty', token, staff }: Props) {
  const [view, setView] = useState<View>({ mode: 'list' })
  const [notice, setNotice] = useState('')
  const isProfile = record.id === FACULTY_PROFILE

  const directory = useSWR<Directory>(['/api/directory', token], ([path, key]: [string, string]) => api<Directory>(path, key), {
    shouldRetryOnError: false,
  })
  const list = useSWR<ListResponse>(
    ['faculty-list', record.id, token],
    () => api<ListResponse>(`/api/faculty/${record.id}/list?limit=100`, token),
    { shouldRetryOnError: false },
  )

  const open = (next: View) => {
    setNotice('')
    setView(next)
  }

  function saved(id: string, warning?: string) {
    list.mutate()
    setNotice(warning ?? 'Draft saved.')
    setView(warning ? { mode: 'edit', id } : { mode: 'detail', id })
  }

  const canAdd = staff.add_types.includes(record.id)

  return (
    <section className="module-view-container" aria-labelledby="faculty-module-title">
      <div className="interior-heading schema-heading ops-heading">
        <div>
          <div className="eyebrow section-kicker">{categoryName}</div>
          <h1 id="faculty-module-title">{record.name}</h1>
          <p>
            {isProfile
              ? 'Faculty details, areas of specialisation and PhD-guide scope.'
              : 'Programs attended by faculty, with funding support and proofs.'}
          </p>
        </div>
        {view.mode === 'list' && canAdd && (
          <button type="button" className="action solid" disabled={!directory.data} onClick={() => open({ mode: 'new' })}>
            <Plus size={16} /> New record
          </button>
        )}
      </div>

      {notice && <p className="ops-notice" role="status">{notice}</p>}
      {directory.error && <p className="ops-error" role="alert">{errorMessage(directory.error)}</p>}

      {view.mode === 'list' && <FacultyList record={record} list={list} onOpen={(id) => open({ mode: 'detail', id })} />}

      {view.mode === 'new' && directory.data && (
        <FacultyEditor record={record} directory={directory.data} token={token} staff={staff} onSaved={saved} onCancel={() => open({ mode: 'list' })} />
      )}

      {view.mode === 'edit' && directory.data && (
        <EditLoader record={record} id={view.id} directory={directory.data} token={token} staff={staff} notice={notice}
          onSaved={saved} onCancel={() => open({ mode: 'detail', id: view.id })} />
      )}

      {view.mode === 'detail' && (
        <FacultyDetail record={record} id={view.id} token={token} directory={directory.data}
          onBack={() => { list.mutate(); open({ mode: 'list' }) }}
          onEdit={() => open({ mode: 'edit', id: view.id })}
          onChanged={(message) => { list.mutate(); setNotice(message) }}
          onGone={(message) => { list.mutate(); setNotice(message); setView({ mode: 'list' }) }} />
      )}
    </section>
  )
}

// ---------------------------------------------------------------------- list

type Col = { label: string; cell: (s: ListResponse['items'][number]['summary']) => string }
const text = (v: unknown) => (v == null || v === '' ? '—' : String(v))
const yesNo = (v: unknown) => (v == null ? '—' : v ? 'Yes' : 'No')
const shortText = (v: unknown) => { const t = text(v); return t.length > 90 ? `${t.slice(0, 90)}…` : t }

/** Consolidated table: exactly the fields marked * in the requirements. */
const PROFILE_COLUMNS: Col[] = [
  { label: 'Employee ID', cell: (s) => text(s.employee_id) },
  { label: 'Name', cell: (s) => displayName(s.name) || 'Untitled' },
  { label: 'Cadre', cell: (s) => text(s.cadre) },
  { label: 'Employment status', cell: (s) => text(s.employment_status) },
  { label: 'University approval ref. no.', cell: (s) => text(s.university_approval_reference_number) },
  { label: 'Joining date', cell: (s) => text(s.joining_date) },
  { label: 'PhD', cell: (s) => yesNo(s.phd) },
  { label: 'Areas of specialisation', cell: (s) => (s.specialisations?.length ? s.specialisations.join(', ') : '—') },
]
const PROGRAM_COLUMNS: Col[] = [
  { label: 'Faculty', cell: (s) => text(s.faculty_name) },
  { label: 'Employee ID', cell: (s) => text(s.faculty_employee_id) },
  { label: 'Program title', cell: (s) => text(s.program_title) },
  { label: 'Type', cell: (s) => text(s.type) },
  { label: 'Role', cell: (s) => text(s.role) },
  { label: 'Location', cell: (s) => text(s.location) },
  { label: 'Key learning / outcome', cell: (s) => shortText(s.key_learning_or_outcome) },
  { label: 'Proofs', cell: (s) => String(s.proof_count ?? 0) },
]

function FacultyList({ record, list, onOpen }: {
  record: RecordType
  list: ReturnType<typeof useSWR<ListResponse>>
  onOpen: (id: string) => void
}) {
  const isProfile = record.id === FACULTY_PROFILE
  const [query, setQuery] = useState('')
  if (list.error) return <p className="ops-error" role="alert">{errorMessage(list.error)}</p>
  if (!list.data) return <p role="status">Loading records…</p>
  if (!list.data.items.length) {
    return <div className="schema-panel operations-card"><p>No {record.name.toLowerCase()} records yet. Use “New record” to add the first one.</p></div>
  }
  const columns = isProfile ? PROFILE_COLUMNS : PROGRAM_COLUMNS
  const rows = list.data.items.map((item) => ({ item, cells: columns.map((c) => c.cell(item.summary)) }))
  const needle = query.trim().toLowerCase()
  const shown = needle ? rows.filter((r) => r.cells.join(' ').toLowerCase().includes(needle)) : rows
  return (
    <div className="schema-panel operations-card ops-stack">
      <div className="fac-toolbar">
        <input type="search" value={query} placeholder="Search this table…" aria-label="Search records" onChange={(e) => setQuery(e.target.value)} />
        <span className="ops-help">{shown.length} of {rows.length} records</span>
      </div>
      <div className="fac-table-wrap">
        <table className="fac-table">
          <caption className="sr-only">{record.name} records</caption>
          <thead>
            <tr>
              {columns.map((c) => <th key={c.label} scope="col">{c.label}</th>)}
              <th scope="col">Department</th>
              <th scope="col">Year</th>
              <th scope="col">Status</th>
            </tr>
          </thead>
          <tbody>
            {shown.map(({ item, cells }) => (
              <tr key={item.id}>
                {cells.map((cell, index) => (
                  <td key={index}>
                    {index === (isProfile ? 1 : 0)
                      ? <button type="button" className="fac-link" onClick={() => onOpen(item.id)}>{cell}</button>
                      : cell}
                  </td>
                ))}
                <td>{item.department}</td>
                <td>{item.academic_year}</td>
                <td><span className={`fac-status fac-status-${item.status.toLowerCase()}`}>{item.status}</span></td>
              </tr>
            ))}
            {!shown.length && <tr><td colSpan={columns.length + 3}>No records match “{query}”.</td></tr>}
          </tbody>
        </table>
      </div>
      {list.data.has_more && <p className="ops-help">Showing the latest 100 records.</p>}
    </div>
  )
}

// ---------------------------------------------------------------------- edit loader

function EditLoader({ record, id, directory, token, staff, notice, onSaved, onCancel }: {
  record: RecordType; id: string; directory: Directory; token: string; staff: StaffProfile; notice: string
  onSaved: (id: string, warning?: string) => void; onCancel: () => void
}) {
  const detail = useSWR<RecordDetail>(['record', id, token], () => api<RecordDetail>(`/api/records/${id}`, token), { revalidateOnFocus: false })
  const related = useSWR<ProfileRelated | ProgramRelated>(['related', id, token], () => api(`/api/records/${id}/related`, token), { revalidateOnFocus: false })
  if (detail.error || related.error) return <p className="ops-error" role="alert">{errorMessage(detail.error ?? related.error)}</p>
  if (!detail.data || !related.data) return <p role="status">Loading record…</p>
  return <FacultyEditor key={id} record={record} directory={directory} token={token} staff={staff} existing={detail.data}
    related={related.data} notice={notice} onSaved={onSaved} onCancel={onCancel} />
}

// ---------------------------------------------------------------------- detail

function FacultyDetail({ record, id, token, directory, onBack, onEdit, onChanged, onGone }: {
  record: RecordType; id: string; token: string; directory?: Directory
  onBack: () => void; onEdit: () => void; onChanged: (message: string) => void; onGone: (message: string) => void
}) {
  const isProfile = record.id === FACULTY_PROFILE
  const detail = useSWR<RecordDetail>(['record', id, token], () => api<RecordDetail>(`/api/records/${id}`, token))
  const related = useSWR<ProfileRelated | ProgramRelated>(['related', id, token], () => api(`/api/records/${id}/related`, token))
  const [reason, setReason] = useState<null | 'reject' | 'delete'>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  if (detail.error) return <p className="ops-error" role="alert">{errorMessage(detail.error)}</p>
  if (!detail.data) return <p role="status">Loading record…</p>
  const row = detail.data
  // The record endpoint returns ids only, so resolve the names from the directory.
  const names = {
    year: directory?.years.find((y) => y.id === row.academic_year_id)?.label,
    school: directory?.schools.find((s) => s.id === row.school_id)?.name,
    department: directory?.departments.find((d) => d.id === row.department_id)?.name,
    programme: row.programme_id ? directory?.programmes.find((p) => p.id === row.programme_id)?.name : undefined,
  }

  async function act(path: string, options: RequestInit, message: string, gone = false) {
    setBusy(true)
    setError('')
    try {
      await api(path, token, options)
      setReason(null)
      if (gone) return onGone(message)
      await detail.mutate()
      onChanged(message)
    } catch (failure) {
      setError(errorMessage(failure))
    } finally {
      setBusy(false)
    }
  }

  function submitReason(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const text = String(new FormData(event.currentTarget).get('reason') ?? '').trim()
    if (reason === 'reject') void act(`/api/records/${id}/reject`, { method: 'POST', body: JSON.stringify({ reason: text }) }, 'Sent back to draft.')
    if (reason === 'delete') void act(`/api/records/${id}`, { method: 'DELETE', body: JSON.stringify({ reason: text }) }, 'Draft deleted.', true)
  }

  async function downloadProof(proofId: number, filename: string) {
    try {
      const response = await apiResponse(`/api/records/${id}/proofs/${proofId}/download`, token)
      downloadFile(await response.blob(), filename)
    } catch (failure) {
      setError(errorMessage(failure))
    }
  }

  const can = (action: string) => row.actions.includes(action)
  const profile = isProfile ? (related.data as ProfileRelated | undefined) : undefined
  const program = !isProfile ? (related.data as ProgramRelated | undefined) : undefined

  return (
    <div className="schema-panel operations-card ops-stack">
      <div className="ops-account">
        <button type="button" className="action outline" onClick={onBack}><ArrowLeft size={15} /> All records</button>
        <span className={`fac-status fac-status-${row.status.toLowerCase()}`}>{row.status}</span>
      </div>

      {profile?.has_photo && <FacultyPhoto id={id} token={token} />}

      <dl className="ops-detail">
        <div><dt>Academic year</dt><dd>{names.year ?? row.academic_year_id}</dd></div>
        <div><dt>School</dt><dd>{names.school ?? row.school_id}</dd></div>
        <div><dt>Department</dt><dd>{names.department ?? row.department_id}</dd></div>
        <div><dt>Programme</dt><dd>{names.programme ?? '—'}</dd></div>
        {record.columns.map((column, index) => {
          if (isProfile && column.key === 'photo') return null
          if (column.restricted && !row.can_see_restricted) {
            return <div key={column.key}><dt>{plainLabel(record.fields[index])}</dt><dd><LockKeyhole size={13} /> Restricted</dd></div>
          }
          const value = row.details[column.key]
          const text = column.key === 'name' ? displayName(value) : value == null || value === '' ? '—' : column.type === 'boolean' ? (value ? 'Yes' : 'No') : String(value)
          return <div key={column.key}><dt>{plainLabel(record.fields[index])}</dt><dd>{text || '—'}</dd></div>
        })}
        {isProfile && row.proof && <div className="ops-wide"><dt>Proof link</dt><dd><a href={row.proof} target="_blank" rel="noreferrer">{row.proof} <ExternalLink size={13} /></a></dd></div>}
        {row.remarks && <div className="ops-wide"><dt>Remarks</dt><dd>{row.remarks}</dd></div>}
      </dl>

      {related.error && <p className="ops-error" role="alert">{errorMessage(related.error)}</p>}

      {profile && (
        <>
          <section className="fac-section">
            <h3>Areas of specialisation</h3>
            {profile.specialisations.length
              ? <ul className="fac-chips">{profile.specialisations.map((s) => <li key={s}>{s}</li>)}</ul>
              : <p className="ops-help">None added.</p>}
          </section>
          <section className="fac-section">
            <h3>Previous experience</h3>
            {profile.previous_experience.length ? (
              <table className="fac-table">
                <thead><tr><th scope="col">Employer</th><th scope="col">Role</th><th scope="col">From</th><th scope="col">To</th></tr></thead>
                <tbody>{profile.previous_experience.map((e, i) => <tr key={i}><td>{e.employer}</td><td>{e.role}</td><td>{e.from_date}</td><td>{e.to_date ?? 'Present'}</td></tr>)}</tbody>
              </table>
            ) : <p className="ops-help">None added.</p>}
          </section>
          <section className="fac-section">
            <h3>PhD guide scope</h3>
            <ScopeTable scopes={profile.guide_scopes} directory={directory} />
          </section>
        </>
      )}

      {program && (
        <>
          <section className="fac-section">
            <h3>Funding support</h3>
            {program.funding.length ? (
              <table className="fac-table">
                <thead><tr><th scope="col">Sponsoring body</th><th scope="col">Support type</th><th scope="col">Amount (₹)</th></tr></thead>
                <tbody>{program.funding.map((f, i) => <tr key={i}><td>{f.sponsoring_body}</td><td>{f.support_type}</td><td>{Number(f.amount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td></tr>)}</tbody>
              </table>
            ) : <p className="ops-help">None added.</p>}
          </section>
          <section className="fac-section">
            <h3>Proofs</h3>
            {program.proofs.length ? (
              <ul className="fac-proofs">
                {program.proofs.map((p) => (
                  <li key={p.id}>
                    <strong>{p.proof_type}</strong>
                    {p.kind === 'link'
                      ? <a href={p.url ?? '#'} target="_blank" rel="noreferrer">{p.url} <ExternalLink size={13} /></a>
                      : <button type="button" className="fac-link" onClick={() => downloadProof(p.id, p.filename ?? 'proof')}>
                          <FileText size={14} /> {p.filename} <span>{formatBytes(p.size)}</span> <ArrowDownToLine size={13} />
                        </button>}
                  </li>
                ))}
              </ul>
            ) : <p className="ops-help">None added.</p>}
          </section>
        </>
      )}

      {error && <p className="ops-error" role="alert">{error}</p>}

      {reason ? (
        <form className="ops-form" onSubmit={submitReason}>
          <label>{reason === 'reject' ? 'Why is this record being sent back?' : 'Why is this draft being deleted?'}
            <textarea name="reason" required rows={2} maxLength={2000} autoFocus />
          </label>
          <div className="ops-actions">
            <button className="action solid" disabled={busy}>{reason === 'reject' ? 'Send back' : 'Delete draft'}</button>
            <button type="button" className="action outline" onClick={() => setReason(null)}>Cancel</button>
          </div>
        </form>
      ) : (
        <div className="ops-actions">
          {can('edit') && <button type="button" className="action solid" onClick={onEdit}>Edit draft</button>}
          {can('submit') && <button type="button" className="action solid" disabled={busy} onClick={() => act(`/api/records/${id}/submit`, { method: 'POST' }, 'Submitted for review.')}>Submit for review</button>}
          {can('verify') && <button type="button" className="action solid" disabled={busy} onClick={() => act(`/api/records/${id}/verify`, { method: 'POST' }, 'Record verified.')}>Verify</button>}
          {can('reject') && <button type="button" className="action outline" onClick={() => setReason('reject')}>Send back…</button>}
          {can('delete') && <button type="button" className="action outline" onClick={() => setReason('delete')}>Delete draft…</button>}
        </div>
      )}
    </div>
  )
}

function FacultyPhoto({ id, token }: { id: string; token: string }) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    let made = ''
    apiResponse(`/api/records/${id}/photo`, token).then((r) => r.blob()).then((b) => { made = URL.createObjectURL(b); setUrl(made) }).catch(() => {})
    return () => { if (made) URL.revokeObjectURL(made) }
  }, [id, token])
  return url ? <img className="fac-photo-large" src={url} alt="Faculty photo" /> : null
}

function ScopeTable({ scopes, directory }: { scopes: ProfileRelated['guide_scopes']; directory?: Directory }) {
  if (!scopes.length) return <p className="ops-help">None added.</p>
  const school = (id: number) => directory?.schools.find((s) => s.id === id)?.name ?? `School ${id}`
  const dept = (id: number) => directory?.departments.find((d) => d.id === id)?.name ?? `Department ${id}`
  const prog = (id: number | null) => (id ? directory?.programmes.find((p) => p.id === id)?.name ?? `Programme ${id}` : 'Any programme')
  return (
    <table className="fac-table">
      <thead><tr><th scope="col">School</th><th scope="col">Department</th><th scope="col">Programme</th><th scope="col">Domain</th></tr></thead>
      <tbody>{scopes.map((s, i) => <tr key={i}><td>{school(s.school_id)}</td><td>{dept(s.department_id)}</td><td>{prog(s.programme_id)}</td><td>{s.domain ?? '—'}</td></tr>)}</tbody>
    </table>
  )
}
