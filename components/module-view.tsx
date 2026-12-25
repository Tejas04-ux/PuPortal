'use client'

import { useState, useMemo, useEffect, type FormEvent } from 'react'
import {
  FileText,
  Table,
  ShieldCheck,
  Plus,
  ArrowDownToLine,
  Search,
  CheckCircle2,
  Clock,
  AlertCircle,
  FileEdit,
  ExternalLink,
  Eye,
  Trash2,
  X,
  LockKeyhole,
  Check,
} from 'lucide-react'
import type { RecordType } from './accreditation-dictionary'
import { FieldDictionary } from './accreditation-dictionary'
import { shared } from '@/lib/modules'
import { DEMO_RECORDS } from '@/lib/mock-demo-data'
import { api, apiResponse, downloadFile, errorMessage } from '@/lib/accreditation-api'
import type { Directory, RecordDetail, RecordRow } from '@/lib/accreditation-api'
import {
  CLUB_THEMES,
  EVENT_THEMES,
  blockNonDigitKeyDown,
  computeResourcePersonsCount,
  formatDetailValue,
  getClubActivitiesAndAnalysis,
  sanitizeDigitsOnly,
  type OutreachActivityItem,
  type SpeakerPerformerItem,
  type SponsoredEventItem,
} from '@/lib/club-event-helpers'
import { ThemeMultiSelect } from './theme-multi-select'
import { PlacementModuleView } from './placement-module-view'
import { ScholarshipModuleView } from './scholarship-module-view'
interface ModuleViewProps {
  token: string
  record: RecordType
  categoryName?: string
  academicYear?: string
  onOpenRecordsDesk?: () => void
  onExportCsv?: () => void
  isRealUser?: boolean
  userStaff?: any
}

export function ModuleView(props: ModuleViewProps) {
  if (props.record.id === 2) {
    return (
      <PlacementModuleView
        record={props.record}
        categoryName={props.categoryName}
        academicYear={props.academicYear}
        isRealUser={props.isRealUser}
        userStaff={props.userStaff}
        token={props.token}
      />
    )
  }

  if (props.record.id === 6) {
    return (
      <ScholarshipModuleView
        record={props.record}
        categoryName={props.categoryName}
        academicYear={props.academicYear}
        isRealUser={props.isRealUser}
        userStaff={props.userStaff}
      />
    )
  }

  return <GenericModuleView {...props} />
}

function GenericModuleView({
  record,
  token,
  categoryName = 'Accreditation Module',
  academicYear = 'AY 2025-26',
  isRealUser = false,
  userStaff,
}: ModuleViewProps)  {
  const [activeTab, setActiveTab] = useState<'records' | 'schema'>('records')
  const [searchTerm, setSearchTerm] = useState('')
  const [statusFilter, setStatusFilter] = useState<'All' | 'Verified' | 'Submitted' | 'Draft' | 'Rejected'>('All')

  // Live Records in State
  const [moduleRecords, setModuleRecords] = useState<RecordDetail[]>([])
  const [allCrossRecords, setAllCrossRecords] = useState<RecordDetail[]>([])
  const [selectedRecord, setSelectedRecord] = useState<RecordDetail | null>(null)
  const [isAddModalOpen, setIsAddModalOpen] = useState(false)
  const [toastMessage, setToastMessage] = useState<string | null>(null)
  const [selectedThemes, setSelectedThemes] = useState<string[]>([])
  const [sponsoredEvents, setSponsoredEvents] = useState<SponsoredEventItem[]>([{ company_name: '', amount: '' }])
  const [outreachActivities, setOutreachActivities] = useState<OutreachActivityItem[]>([{ title: '', type: 'Outreach', date: '', participants: '', description: '' }])
  const [speakersPerformers, setSpeakersPerformers] = useState<SpeakerPerformerItem[]>([{ name: '', designation: '', organisation: '' }])
  const [eventTitleDraft, setEventTitleDraft] = useState('')
  const [eventCoordinatorDraft, setEventCoordinatorDraft] = useState('')
  const [eventClubDraft, setEventClubDraft] = useState('')

  // Initialize or re-sync records when record.id or isRealUser changes
  useEffect(() => {
  let cancelled = false

  async function loadRecords() {
    if (isRealUser && (record.id === 1 || record.id === 5)) {
      try {
        const response = await api<{
          items: RecordRow[]
          has_more: boolean
        }>(`/api/records?type_id=${record.id}&limit=100&offset=0`, token)

        const details = await Promise.all(
          response.items.map((item) =>
            api<RecordDetail>(`/api/records/${item.id}`, token)
          )
        )

        if (!cancelled) setModuleRecords(details)
      } catch (error) {
        if (!cancelled) {
          setModuleRecords([])
          setToastMessage(errorMessage(error))
        }
      }
    } else if (isRealUser) {
      try {
        const stored = localStorage.getItem('pu_real_records')
        const list: RecordDetail[] = stored ? JSON.parse(stored) : []
        if (!cancelled) {
          setModuleRecords(list.filter((r) => r.type_id === record.id))
          setAllCrossRecords(list)
        }
      } catch {
        if (!cancelled) {
          setModuleRecords([])
          setAllCrossRecords([])
        }
      }
    } else {
      setModuleRecords(DEMO_RECORDS.filter((r) => r.type_id === record.id))
      setAllCrossRecords(DEMO_RECORDS)
    }
  }

  void loadRecords()

  setSearchTerm('')
  setStatusFilter('All')
  setSelectedRecord(null)
  setIsAddModalOpen(false)
  setSelectedThemes([])
  setSponsoredEvents([{ company_name: '', amount: '' }])
  setOutreachActivities([{ title: '', type: 'Outreach', date: '', participants: '', description: '' }])
  setSpeakersPerformers([{ name: '', designation: '', organisation: '' }])
  setEventTitleDraft('')
  setEventCoordinatorDraft('')
  setEventClubDraft('')

  return () => {
    cancelled = true
  }
}, [record.id, isRealUser, token])

  // Helper to persist changes to real records store
  const persistRealRecords = (updatedModuleList: RecordDetail[]) => {
    if (!isRealUser) return
    try {
      const stored = localStorage.getItem('pu_real_records')
      const all: RecordDetail[] = stored ? JSON.parse(stored) : []
      const others = all.filter((r) => r.type_id !== record.id)
      const combined = [...updatedModuleList, ...others]
      localStorage.setItem('pu_real_records', JSON.stringify(combined))
      setAllCrossRecords(combined)
      window.dispatchEvent(new Event('pu_records_changed'))
    } catch {}
  }

  const liveDerivedResourcePersons = useMemo(() => {
    if (record.id !== 17) return 0
    return computeResourcePersonsCount(
      {
        event_title: eventTitleDraft,
        coordinator_convener: eventCoordinatorDraft,
        organising_club_committee: eventClubDraft,
        speakers_performers: speakersPerformers.filter((s) => s.name.trim()),
      },
      allCrossRecords
    )
  }, [record.id, eventTitleDraft, eventCoordinatorDraft, eventClubDraft, speakersPerformers, allCrossRecords])

  const selectedClubSummary = useMemo(() => {
    if (record.id !== 7 || !selectedRecord) return null
    return getClubActivitiesAndAnalysis(selectedRecord.details, allCrossRecords)
  }, [record.id, selectedRecord, allCrossRecords])

  // Toast auto-clear
  useEffect(() => {
    if (!toastMessage) return
    const timer = setTimeout(() => setToastMessage(null), 3500)
    return () => clearTimeout(timer)
  }, [toastMessage])

  // Compute stats
  const stats = useMemo(() => {
    const total = moduleRecords.length
    const verified = moduleRecords.filter((r) => r.status === 'Verified').length
    const submitted = moduleRecords.filter((r) => r.status === 'Submitted').length
    const draft = moduleRecords.filter((r) => r.status === 'Draft').length
    const rejected = moduleRecords.filter((r) => r.status === 'Rejected').length
    return { total, verified, submitted, draft, rejected }
  }, [moduleRecords])

  // Filter records by search and status
  const filteredRecords = useMemo(() => {
    return moduleRecords.filter((row) => {
      if (statusFilter !== 'All' && row.status !== statusFilter) return false
      if (!searchTerm.trim()) return true

      const query = searchTerm.toLowerCase()
      // Search in details values
      const detailsValues = Object.values(row.details || {})
        .map((v) => String(v).toLowerCase())
        .join(' ')
      const meta = `${row.programme || ''} ${row.department || ''} ${row.status} ${row.remarks || ''}`.toLowerCase()

      return detailsValues.includes(query) || meta.includes(query)
    })
  }, [moduleRecords, statusFilter, searchTerm])

  // Determine top 4-5 dynamic columns from record.columns / record.fields to display in table
  const displayColumns = useMemo(() => {
    return record.columns
      .map((col, idx) => ({
        key: col.key,
        label: record.fields[idx] || col.key,
        type: col.type,
      }))
      .slice(0, 5)
  }, [record])

  // Handlers
  const handleVerify = (recId: string) => {
    const updated = moduleRecords.map((r) =>
      r.id === recId ? { ...r, status: 'Verified' as const } : r
    )
    setModuleRecords(updated)
    persistRealRecords(updated)
    if (selectedRecord?.id === recId) {
      setSelectedRecord((prev) => (prev ? { ...prev, status: 'Verified' as const } : null))
    }
    setToastMessage('Record marked as Verified by IQAC Coordinator.')
  }

  const handleReject = (recId: string) => {
    const reason = window.prompt('Enter rejection remark/observation for this record:', 'Please attach supporting verification certificate.')
    if (reason === null) return

    const updated = moduleRecords.map((r) =>
      r.id === recId ? { ...r, status: 'Rejected' as const, remarks: reason } : r
    )
    setModuleRecords(updated)
    persistRealRecords(updated)
    if (selectedRecord?.id === recId) {
      setSelectedRecord((prev) =>
        prev ? { ...prev, status: 'Rejected' as const, remarks: reason } : null
      )
    }
    setToastMessage('Record status updated to Rejected with remark.')
  }

  const handleDelete = (recId: string) => {
    if (!window.confirm('Are you sure you want to delete this record?')) return
    const updated = moduleRecords.filter((r) => r.id !== recId)
    setModuleRecords(updated)
    persistRealRecords(updated)
    if (selectedRecord?.id === recId) setSelectedRecord(null)
    setToastMessage('Record removed from module.')
  }

  // Handle Add Record submit conforming to schema
  const handleAddSubmit = async (e: FormEvent<HTMLFormElement>) => {
  e.preventDefault()

  const formData = new FormData(e.currentTarget)
  const newDetails: Record<string, unknown> = {}
  const invalidJsonFields: string[] = []

  record.columns.forEach((col) => {
    if ((record.id === 7 || record.id === 17) && col.key === 'themes') {
      if (selectedThemes.length > 0) newDetails.themes = selectedThemes
      return
    }
    if (record.id === 7 && col.key === 'sponsored_events') {
      const cleaned = sponsoredEvents
        .filter((item) => item.company_name.trim() || String(item.amount).trim())
        .map((item) => ({
          company_name: item.company_name.trim(),
          amount: Number(item.amount) || 0,
        }))
      if (cleaned.length > 0) newDetails.sponsored_events = cleaned
      return
    }
    if (record.id === 7 && col.key === 'outreach_extension_activities') {
      const cleaned = outreachActivities
        .filter((item) => item.title.trim())
        .map((item) => ({
          title: item.title.trim(),
          type: item.type.trim() || 'Outreach',
          date: item.date || undefined,
          participants: item.participants ? Number(item.participants) : undefined,
          description: item.description?.trim() || undefined,
        }))
      if (cleaned.length > 0) newDetails.outreach_extension_activities = cleaned
      return
    }
    if (record.id === 17 && col.key === 'speakers_performers') {
      const cleaned = speakersPerformers
        .filter((item) => item.name.trim())
        .map((item) => ({
          name: item.name.trim(),
          designation: item.designation?.trim() || undefined,
          organisation: item.organisation?.trim() || undefined,
        }))
      if (cleaned.length > 0) newDetails.speakers_performers = cleaned
      return
    }
    if (record.id === 17 && col.key === 'number_of_resource_persons') {
      return
    }

    const val = formData.get(col.key)

    if (val !== null && val !== '') {
      if (col.type === 'boolean') {
        newDetails[col.key] = val === 'yes' || val === 'true'
      } else if (col.type === 'smallint' || col.type === 'integer') {
        newDetails[col.key] = Number(val)
      } else if (col.type === 'jsonb') {
        try {
          newDetails[col.key] = JSON.parse(String(val))
        } catch {
          invalidJsonFields.push(col.key)
        }
      } else {
        newDetails[col.key] = String(val)
      }
    }
  })

  if (record.id === 17) {
    newDetails.number_of_resource_persons = computeResourcePersonsCount(newDetails, allCrossRecords)
  }

  if (record.id === 5 && !invalidJsonFields.includes('gender_wise_count')) {
    const male = formData.get('gender_male')
    const female = formData.get('gender_female')
    const other = formData.get('gender_other')

    if (male !== null || female !== null || other !== null) {
      newDetails.gender_wise_count = {
        male: Number(male || 0),
        female: Number(female || 0),
        other: Number(other || 0),
      }
    }
  }
  if (invalidJsonFields.length) {
    setToastMessage(`Invalid JSON in: ${invalidJsonFields.join(', ')}`)
    return
  }

  const proofFile = formData.get('proof_file')
  const file = proofFile instanceof File && proofFile.size > 0
    ? proofFile
    : null

  const statusVal = (formData.get('status') as string) || 'Submitted'
  const remarksVal = String(formData.get('remarks') || '')

  // Connect Modules 01 and 05 to the real backend.
  if (isRealUser && (record.id === 1 || record.id === 5)) {
    try {
      if (file && file.size > 3 * 1024 * 1024) {
        throw new Error('Evidence file must be under 3 MB.')
      }

      const directory = await api<Directory>('/api/directory', token)

      const normalise = (value: string) =>
        value.toLowerCase().replace(/[^a-z0-9]/g, '')

      const selectedYear = String(academicYear || '')
        .replace(/\s*\(Current\)/i, '')
        .trim()

      const year = directory.years.find(
        (item) => normalise(item.label) === normalise(selectedYear)
      )

      const school = directory.schools.find(
        (item) => item.id === userStaff?.school_id
      )

      const departmentName = String(formData.get('department') || '')
      const department = directory.departments.find(
        (item) =>
          item.school_id === school?.id &&
          (
            normalise(item.name) === normalise(departmentName) ||
            normalise(departmentName).includes(normalise(item.name))
          )
      )

      const programmeName = String(formData.get('programme') || '')
      const programme = directory.programmes.find(
        (item) =>
          item.department_id === department?.id &&
          normalise(item.name) === normalise(programmeName)
      )

      if (!year || !school || !department || !programme) {
        throw new Error(
          'Could not match the selected academic year, school, department or programme with the directory.'
        )
      }

      const saved = await api<{ id: string }>('/api/records', token, {
        method: 'POST',
        body: JSON.stringify({
          type_id: record.id,
          academic_year_id: year.id,
          school_id: school.id,
          department_id: department.id,
          programme_id: programme.id,
          proof: null,
          remarks: remarksVal,
          details: newDetails,
        }),
      })

      if (file) {
        const base64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader()
          reader.onload = () =>
            resolve(String(reader.result).split(',')[1] || '')
          reader.onerror = () => reject(new Error('Could not read evidence file.'))
          reader.readAsDataURL(file)
        })

        await api(`/api/records/${saved.id}/evidence`, token, {
          method: 'PUT',
          body: JSON.stringify({
            filename: file.name,
            content_type: file.type || 'application/pdf',
            content_base64: base64,
          }),
        })
      }

      if (statusVal === 'Submitted') {
        await api(`/api/records/${saved.id}/submit`, token, {
          method: 'POST',
        })
      }

      const freshRecord = await api<RecordDetail>(
        `/api/records/${saved.id}`,
        token
      )

      setModuleRecords((previous) => [freshRecord, ...previous])
      setIsAddModalOpen(false)
      setToastMessage('Record saved successfully.')
      return
    } catch (error) {
      setToastMessage(errorMessage(error))
      return
    }
  }

  // Keep existing demo/local behaviour for other modules.
  setToastMessage('Backend connection is not enabled for this module.')
}

  // CSV Export of actual records
  const handleExportCsv = () => {
    const headers = [
      'Record ID',
      'Status',
      'Department',
      'Programme',
      ...record.fields,
      'Proof Document',
      'Remarks',
    ]

    const rows = moduleRecords.map((r) => {
      const colValues = record.columns.map((col) => {
        const val = r.details?.[col.key]
        if (val === null || val === undefined) return ''
        const text = typeof val === 'object' ? JSON.stringify(val) : String(val)
        return `"${text.replace(/"/g, '""')}"`
      })

      return [
        r.id,
        r.status,
        `"${r.department || ''}"`,
        `"${r.programme || ''}"`,
        ...colValues,
        `"${r.proof || ''}"`,
        `"${r.remarks || ''}"`,
      ].join(',')
    })

    const csvContent = 'data:text/csv;charset=utf-8,\uFEFF' + [headers.join(','), ...rows].join('\n')
    const encodedUri = encodeURI(csvContent)
    const link = document.createElement('a')
    link.setAttribute('href', encodedUri)
    link.setAttribute('download', `${record.table}_records_${academicYear.replace(/[^a-zA-Z0-9]/g, '_')}.csv`)
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
  }

  const badgeFormatted = String(record.id).padStart(2, '0')

  return (
    <section className="module-view-container" aria-labelledby="module-view-title">
      {/* Toast alert */}
      {toastMessage && (
        <div className="module-toast" role="status">
          <CheckCircle2 size={16} />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Module Banner */}
      <div className="module-view-hero">
        <div className="module-view-hero-badge">{badgeFormatted}</div>
        <div className="module-view-hero-details">
          <div className="module-view-category-tag">{categoryName}</div>
          <h1 id="module-view-title" className="module-view-hero-title">
            {record.name}
          </h1>
          <p className="module-view-hero-table">
            PostgreSQL Table: <code>accreditation.{record.table}</code>
          </p>

          {/* Quick Metrics KPI bar */}
          <div className="module-kpi-bar">
            <span className="module-kpi-chip total">
              Total: <strong>{stats.total}</strong>
            </span>
            <span className="module-kpi-chip verified">
              <CheckCircle2 size={12} /> Verified: <strong>{stats.verified}</strong>
            </span>
            <span className="module-kpi-chip submitted">
              <Clock size={12} /> Awaiting Review: <strong>{stats.submitted}</strong>
            </span>
            {stats.draft > 0 && (
              <span className="module-kpi-chip draft">
                <FileEdit size={12} /> Draft: <strong>{stats.draft}</strong>
              </span>
            )}
            {stats.rejected > 0 && (
              <span className="module-kpi-chip rejected">
                <AlertCircle size={12} /> Rejected: <strong>{stats.rejected}</strong>
              </span>
            )}
          </div>
        </div>

        <div className="module-view-hero-actions flex items-center gap-2">
          <button
            type="button"
            onClick={() => setIsAddModalOpen(true)}
            className="report-btn-primary flex items-center gap-1.5"
            title="Add a new accreditation record conforming to schema"
          >
            <Plus size={15} />
            <span>Add Record</span>
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="report-btn-outline flex items-center gap-1.5"
            title="Export CSV of current records"
          >
            <ArrowDownToLine size={15} />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* View Switch Tabs */}
      <div className="module-view-tabs">
        <button
          type="button"
          onClick={() => setActiveTab('records')}
          className={`module-view-tab-btn ${activeTab === 'records' ? 'module-view-tab-active' : ''}`}
        >
          <Table size={15} />
          <span>Records Workbench ({moduleRecords.length} Records)</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('schema')}
          className={`module-view-tab-btn ${activeTab === 'schema' ? 'module-view-tab-active' : ''}`}
        >
          <ShieldCheck size={15} />
          <span>Schema & Field Specifications ({record.fields.length} Fields)</span>
        </button>
      </div>

      {/* Tab Content */}
      <div className="module-view-content">
        {activeTab === 'records' && (
          <div className="flex flex-col gap-3">
            {/* Control Bar: Search & Status Filters */}
            <div className="module-view-controls">
              <div className="module-search-wrapper">
                <Search className="module-search-icon" size={15} />
                <input
                  type="text"
                  placeholder={`Search ${record.name.toLowerCase()} records by keywords, names, IDs...`}
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="module-search-input"
                />
              </div>

              <div className="module-status-filters">
                {(['All', 'Verified', 'Submitted', 'Draft', 'Rejected'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatusFilter(st)}
                    className={`module-filter-pill ${statusFilter === st ? 'active' : ''}`}
                  >
                    {st}
                    {st === 'All'
                      ? ` (${stats.total})`
                      : st === 'Verified'
                      ? ` (${stats.verified})`
                      : st === 'Submitted'
                      ? ` (${stats.submitted})`
                      : st === 'Draft'
                      ? ` (${stats.draft})`
                      : ` (${stats.rejected})`}
                  </button>
                ))}
              </div>
            </div>

            {/* Data Records Table */}
            <div className="module-data-table-card">
              <div className="overflow-x-auto">
                <table className="module-data-table">
                  <thead>
                    <tr>
                      <th style={{ width: '40px' }}>#</th>
                      {displayColumns.map((col) => (
                        <th key={col.key}>{col.label}</th>
                      ))}
                      <th>Department / Programme</th>
                      <th>Proof & Evidence</th>
                      <th>Status</th>
                      <th style={{ textAlign: 'right' }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredRecords.length > 0 ? (
                      filteredRecords.map((row, idx) => (
                        <tr key={row.id}>
                          <td style={{ color: '#8c7d83', fontWeight: 600 }}>{idx + 1}</td>
                          {displayColumns.map((col) => {
                            const val = row.details?.[col.key]
                            const formatted = formatDetailValue(val)
                            return (
                              <td key={col.key}>
                                <span className="font-medium text-gray-900">{formatted}</span>
                              </td>
                            )
                          })}
                          <td>
                            <div className="text-xs">
                              <span className="font-semibold text-gray-800">{row.department || 'COMP'}</span>
                              {row.programme && (
                                <span className="block text-gray-500 text-[11px]">{row.programme}</span>
                              )}
                            </div>
                          </td>
                          <td>
                            {row.proof ? (
                              <a
                                href={row.proof}
                                target="_blank"
                                rel="noreferrer"
                                className="module-proof-link"
                                title={row.evidence?.filename || 'Evidence File'}
                              >
                                <FileText size={12} />
                                <span>{row.evidence?.filename || 'Proof Document'}</span>
                              </a>
                            ) : (
                              <span className="module-proof-missing">
                                <AlertCircle size={11} /> Missing Proof
                              </span>
                            )}
                          </td>
                          <td>
                            <span
                              className={`module-status-badge ${
                                row.status === 'Verified'
                                  ? 'verified'
                                  : row.status === 'Submitted'
                                  ? 'submitted'
                                  : row.status === 'Draft'
                                  ? 'draft'
                                  : 'rejected'
                              }`}
                            >
                              {row.status === 'Verified' && <CheckCircle2 size={12} />}
                              {row.status === 'Submitted' && <Clock size={12} />}
                              {row.status === 'Draft' && <FileEdit size={12} />}
                              {row.status === 'Rejected' && <AlertCircle size={12} />}
                              <span>{row.status}</span>
                            </span>
                          </td>
                          <td style={{ textAlign: 'right' }}>
                            <div className="module-action-group justify-end">
                              <button
                                type="button"
                                onClick={() => setSelectedRecord(row)}
                                className="module-action-btn"
                                title="View Record Details"
                              >
                                <Eye size={12} />
                                <span>View</span>
                              </button>
                              {row.status !== 'Verified' && (
                                <button
                                  type="button"
                                  onClick={() => handleVerify(row.id)}
                                  className="module-action-btn verify"
                                  title="Verify Record"
                                >
                                  <Check size={12} />
                                  <span>Verify</span>
                                </button>
                              )}
                              {row.status === 'Submitted' && (
                                <button
                                  type="button"
                                  onClick={() => handleReject(row.id)}
                                  className="module-action-btn reject"
                                  title="Reject with remarks"
                                >
                                  <X size={12} />
                                  <span>Reject</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleDelete(row.id)}
                                className="module-action-btn"
                                title="Delete Record"
                              >
                                <Trash2 size={12} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={displayColumns.length + 4}>
                          <div className="module-empty-state">
                            <Table className="module-empty-icon" size={32} />
                            <h3 className="font-semibold text-gray-700 mb-1">No records found</h3>
                            <p className="text-xs text-gray-500 mb-3">
                              {searchTerm || statusFilter !== 'All'
                                ? 'No records match your filter criteria.'
                                : `No accreditation records entered yet for ${record.name}.`}
                            </p>
                            <button
                              type="button"
                              onClick={() => setIsAddModalOpen(true)}
                              className="report-btn-primary inline-flex items-center gap-1.5"
                            >
                              <Plus size={14} />
                              <span>Add First Record</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* Technical Schema Specification Tab */}
        {activeTab === 'schema' && (
          <div className="flex flex-col gap-4">
            <div className="module-field-dictionary-card">
              <FieldDictionary record={record} />
            </div>

            <div className="module-governance-card">
              <h2 className="text-base font-semibold text-gray-800 mb-2">Common Accreditation Fields</h2>
              <p className="text-xs text-gray-500 mb-4">
                These {shared.length} standard audit and workflow fields apply automatically to every record in{' '}
                <code>accreditation.{record.table}</code>.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                {shared.map((field) => (
                  <div
                    key={field}
                    className="p-3 bg-gray-50 border border-gray-200 rounded-md text-xs font-medium text-gray-700"
                  >
                    {field}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Modal: Add New Record Conforming to Schema */}
      {isAddModalOpen && (
        <div className="module-modal-overlay" role="dialog" aria-modal="true">
          <div className="module-modal-box">
            <div className="module-modal-header">
              <h3 className="module-modal-title">
                Add Record ┬╖ {record.name} ({badgeFormatted})
              </h3>
              <button
                type="button"
                onClick={() => setIsAddModalOpen(false)}
                className="module-modal-close"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleAddSubmit} className="flex flex-col flex-1 overflow-hidden">
              <div className="module-modal-body">
                <div className="module-form-grid">
                  {/* Governance fields */}
                  <div className="module-form-group">
                    <label className="module-form-label">Department</label>
                    <select name="department" className="module-form-select" defaultValue="Computer Engineering (COMP)">
                      <option value="Computer Engineering (COMP)">Computer Engineering (COMP)</option>
                      <option value="Information Technology (IT)">Information Technology (IT)</option>
                      <option value="Mechanical Engineering (MECH)">Mechanical Engineering (MECH)</option>
                      <option value="Management Studies (MBA)">Management Studies (MBA)</option>
                    </select>
                  </div>

                  <div className="module-form-group">
                    <label className="module-form-label">Programme</label>
                    <select name="programme" className="module-form-select" defaultValue="B.Tech Computer Engineering">
                      <option value="B.Tech Computer Engineering">B.Tech Computer Engineering</option>
                      <option value="M.Tech Computer Engineering">M.Tech Computer Engineering</option>
                      <option value="B.Tech Information Technology">B.Tech Information Technology</option>
                      <option value="MBA General">MBA General</option>
                    </select>
                  </div>

                  {/* Schema fields dynamically generated */}
                  {record.columns.map((col, idx) => {
                    if (record.id === 5 && col.key === 'gender_wise_count') return null
                    const label = record.fields[idx] || col.key
                    if ((record.id === 7 || record.id === 17) && col.key === 'themes') {
                      const choices = record.id === 7 ? CLUB_THEMES : EVENT_THEMES
                      return (
                        <div key={col.key} className="module-form-group full-width">
                          <label className="module-form-label">
                            <span>{label}</span>
                          </label>
                          <ThemeMultiSelect
                            options={choices}
                            selected={selectedThemes}
                            onChange={setSelectedThemes}
                          />
                        </div>
                      )
                    }

                    if (record.id === 7 && col.key === 'sponsored_events') {
                      return (
                        <div key={col.key} className="module-form-group full-width">
                          <label className="module-form-label">
                            <span>{label}</span>
                          </label>
                          <div className="flex flex-col gap-2">
                            {sponsoredEvents.map((item, sIdx) => (
                              <div key={sIdx} className="flex items-center gap-2">
                                <input
                                  type="text"
                                  placeholder="Company Name"
                                  value={item.company_name}
                                  onChange={(e) =>
                                    setSponsoredEvents((prev) =>
                                      prev.map((row, i) => (i === sIdx ? { ...row, company_name: e.target.value } : row))
                                    )
                                  }
                                  className="module-form-input flex-1"
                                />
                                <input
                                  type="number"
                                  min={0}
                                  inputMode="numeric"
                                  placeholder="Amount (INR)"
                                  value={item.amount}
                                  onKeyDown={(e) => blockNonDigitKeyDown(e, true)}
                                  onChange={(e) =>
                                    setSponsoredEvents((prev) =>
                                      prev.map((row, i) => (i === sIdx ? { ...row, amount: e.target.value } : row))
                                    )
                                  }
                                  className="module-form-input w-40"
                                />
                                {sponsoredEvents.length > 1 && (
                                  <button
                                    type="button"
                                    onClick={() => setSponsoredEvents((prev) => prev.filter((_, i) => i !== sIdx))}
                                    className="module-action-btn reject"
                                    title="Remove"
                                  >
                                    <X size={12} />
                                  </button>
                                )}
                              </div>
                            ))}
                            <button
                              type="button"
                              onClick={() => setSponsoredEvents((prev) => [...prev, { company_name: '', amount: '' }])}
                              className="text-xs font-semibold text-[#641d31] hover:underline self-start"
                            >
                              + Add Sponsored Event
                            </button>
                          </div>
                        </div>
                      )
                    }

                    if (record.id === 7 && col.key === 'outreach_extension_activities') {
                      return (
                        <div key={col.key} className="module-form-group full-width">
                          <label className="module-form-label">
                            <span>{label}</span>
                          </label>
                          <div className="flex flex-col gap-2">
                            {outreachActivities.map((item, oIdx) => (
                              <div key={oIdx} className="grid grid-cols-1 sm:grid-cols-4 gap-2 p-2 bg-gray-50 rounded border border-gray-200">
                                <input
                                  type="text"
                                  placeholder="Activity Title"
                                  value={item.title}
                                  onChange={(e) =>
                                    setOutreachActivities((prev) =>
                                      prev.map((row, i) => (i === oIdx ? { ...row, title: e.target.value } : row))
                                    )
                                  }
                                  className="module-form-input sm:col-span-2"
                                />
                                <input
                                  type="text"
                                  placeholder="Type (e.g. Outreach, IV)"
                                  value={item.type}
                                  onChange={(e) =>
                                    setOutreachActivities((prev) =>
                                      prev.map((row, i) => (i === oIdx ? { ...row, type: e.target.value } : row))
                                    )
                                  }
                                  className="module-form-input"
                                />
                                <div className="flex items-center gap-1">
                                  <input
                                    type="date"
                                    value={item.date || ''}
                                    onChange={(e) =>
                                      setOutreachActivities((prev) =>
                                        prev.map((row, i) => (i === oIdx ? { ...row, date: e.target.value } : row))
                                      )
                                    }
                                    className="module-form-input flex-1"
                                  />
                                  {outreachActivities.length > 1 && (
                                    <button
                                      type="button"
                                      onClick={() => setOutreachActivities((prev) => prev.filter((_, i) => i !== oIdx))}
                                      className="module-action-btn reject"
                                      title="Remove"
                                    >
                                      <X size={12} />
                                    </button>
                                  )}
                                </div>
                                <input
                                  type="number"
                                  min={0}
                                  inputMode="numeric"
                                  placeholder="Participants"
                                  value={item.participants ?? ''}
                                  onKeyDown={(e) => blockNonDigitKeyDown(e)}
                                  onChange={(e) =>
                                    setOutreachActivities((prev) =>
                                      prev.map((row, i) =>
                                        i === oIdx ? { ...row, participants: sanitizeDigitsOnly(e.target.value) } : row
                                      )
                                    )
                                  }
                                  className="module-form-input"
                                />
                                <input
                                  type="text"
                                  placeholder="Description"
                                  value={item.description || ''}
                                  onChange={(e) =>
                                    setOutreachActivities((prev) =>
                                      prev.map((row, i) => (i === oIdx ? { ...row, description: e.target.value } : row))
                                    )
                                  }
                                  className="module-form-input sm:col-span-3"
                                />
                              </div>
                            ))}
                            <button
                              type="button"
                              onClick={() =>
                                setOutreachActivities((prev) => [
                                  ...prev,
                                  { title: '', type: 'Outreach', date: '', participants: '', description: '' },
                                ])
                              }
                              className="text-xs font-semibold text-[#641d31] hover:underline self-start"
                            >
                              + Add Outreach / Extension Activity
                            </button>
                          </div>
                        </div>
                      )
                    }

                    if (record.id === 17 && col.key === 'speakers_performers') {
                      return (
                        <div key={col.key} className="module-form-group full-width">
                          <label className="module-form-label">
                            <span>{label}</span>
                          </label>
                          <div className="flex flex-col gap-2">
                            {speakersPerformers.map((item, spIdx) => (
                              <div key={spIdx} className="flex flex-wrap items-center gap-2">
                                <input
                                  type="text"
                                  placeholder="Name"
                                  value={item.name}
                                  onChange={(e) =>
                                    setSpeakersPerformers((prev) =>
                                      prev.map((row, i) => (i === spIdx ? { ...row, name: e.target.value } : row))
                                    )
                                  }
                                  className="module-form-input flex-1"
                                />
                                <input
                                  type="text"
                                  placeholder="Designation"
                                  value={item.designation || ''}
                                  onChange={(e) =>
                                    setSpeakersPerformers((prev) =>
                                      prev.map((row, i) => (i === spIdx ? { ...row, designation: e.target.value } : row))
                                    )
                                  }
                                  className="module-form-input flex-1"
                                />
                                <input
                                  type="text"
                                  placeholder="Organisation"
                                  value={item.organisation || ''}
                                  onChange={(e) =>
                                    setSpeakersPerformers((prev) =>
                                      prev.map((row, i) => (i === spIdx ? { ...row, organisation: e.target.value } : row))
                                    )
                                  }
                                  className="module-form-input flex-1"
                                />
                                {speakersPerformers.length > 1 && (
                                  <button
                                    type="button"
                                    onClick={() => setSpeakersPerformers((prev) => prev.filter((_, i) => i !== spIdx))}
                                    className="module-action-btn reject"
                                    title="Remove"
                                  >
                                    <X size={12} />
                                  </button>
                                )}
                              </div>
                            ))}
                            <button
                              type="button"
                              onClick={() =>
                                setSpeakersPerformers((prev) => [...prev, { name: '', designation: '', organisation: '' }])
                              }
                              className="text-xs font-semibold text-[#641d31] hover:underline self-start"
                            >
                              + Add Speaker / Performer
                            </button>
                          </div>
                        </div>
                      )
                    }

                    if (record.id === 17 && col.key === 'number_of_resource_persons') {
                      return (
                        <div key={col.key} className="module-form-group">
                          <label className="module-form-label">
                            <span>{label}</span>
                            <span className="text-[10px] font-semibold text-gray-500 ml-1">(Auto-derived)</span>
                          </label>
                          <input
                            type="number"
                            name={col.key}
                            value={liveDerivedResourcePersons}
                            readOnly
                            disabled
                            className="module-form-input bg-gray-100 text-gray-700 cursor-not-allowed"
                          />
                        </div>
                      )
                    }

                    const trackEventFieldChange =
                      record.id === 17 &&
                      (col.key === 'event_title' ||
                        col.key === 'coordinator_convener' ||
                        col.key === 'organising_club_committee')

                    return (
                      <div key={col.key} className="module-form-group">
                        <label className="module-form-label">
                          <span>{label}</span>
                          {col.restricted && (
                            <span className="restricted-tag">
                              <LockKeyhole size={10} /> Restricted
                            </span>
                          )}
                        </label>

                      {record.id === 5 && col.key === 'students_enrolled' ? (
 <div
  className="grid grid-cols-4 gap-2"
  onInput={(e) => {
    const form = e.currentTarget.closest('form')
    const male = Number((form?.querySelector('[name="gender_male"]') as HTMLInputElement)?.value || 0)
    const female = Number((form?.querySelector('[name="gender_female"]') as HTMLInputElement)?.value || 0)
    const other = Number((form?.querySelector('[name="gender_other"]') as HTMLInputElement)?.value || 0)
    const total = form?.querySelector('[name="students_enrolled"]') as HTMLInputElement | null
    if (total) total.value = String(male + female + other)
  }}
>
  {[
    { name: 'gender_male', label: 'Male' },
    { name: 'gender_female', label: 'Female' },
    { name: 'gender_other', label: 'Other' },
    { name: 'students_enrolled', label: 'Total' },
  ].map((item) => (
    <div key={item.name}>
      <label className="module-form-label">{item.label}</label>
      <input
        type="number"
        min="0"
        name={item.name}
        className="module-form-input"
        readOnly={item.name === 'students_enrolled'}
      />
    </div>
  ))}
</div>
) : col.type === 'boolean' ? (
                          <select name={col.key} className="module-form-select">
                            <option value="yes">Yes</option>
                            <option value="no">No</option>
                          </select>
                        ) : col.options && col.options.length > 0 ? (
                          <select name={col.key} className="module-form-select">
                            <option value="">Select an option</option>
                            {col.options.map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                        ) : col.type === 'smallint' || col.type === 'integer' ? (
                          <input
                            type="number"
                            name={col.key}
                            min={0}
                            inputMode="numeric"
                            onKeyDown={(e) => blockNonDigitKeyDown(e)}
                            onInput={(e) => {
                              e.currentTarget.value = sanitizeDigitsOnly(e.currentTarget.value)
                            }}
                            readOnly={record.id === 5 && col.key === 'students_enrolled'}
                            placeholder={
  ['students_enrolled', 'students_attended', 'students_completed', 'students_certified'].includes(col.key)
    ? 'e.g. 30'
    : 'e.g. 2025'
}
                            className="module-form-input"
                          />
                        ) : col.type === 'date' ? (
                          <input type="date" name={col.key} className="module-form-input" />
                        ) : (
                          <input
                            type="text"
                            name={col.key}
                            placeholder={`Enter ${label.toLowerCase()}`}
                            onChange={
                              trackEventFieldChange
                                ? (e) => {
                                    const val = e.target.value
                                    if (col.key === 'event_title') setEventTitleDraft(val)
                                    else if (col.key === 'coordinator_convener') setEventCoordinatorDraft(val)
                                    else if (col.key === 'organising_club_committee') setEventClubDraft(val)
                                  }
                                : undefined
                            }
                            className="module-form-input"
                          />
                        )}
                      </div>
                    )
                  })}

                  {/* Proof Attachment */}
                  <div className="module-form-group">
  <label className="module-form-label">
    Proof and Evidence (PDF, PNG, JPEG or TXT ΓÇö max 3 MB)
  </label>
  <input
    type="file"
    name="proof_file"
    accept=".pdf,.png,.jpg,.jpeg,.txt,application/pdf,image/png,image/jpeg,text/plain"
    className="module-form-input"
  />
</div>

                  {/* Submission status */}
                  <div className="module-form-group">
                    <label className="module-form-label">Initial Status</label>
                    <select name="status" className="module-form-select" defaultValue="Submitted">
                      <option value="Submitted">Submit for Verification (Recommended)</option>
                      <option value="Draft">Save as Draft</option>
                    </select>
                  </div>

                  <div className="module-form-group full-width">
                    <label className="module-form-label">Audit Remarks / Notes</label>
                    <textarea
                      name="remarks"
                      rows={2}
                      placeholder="Optional notes or remarks regarding verification evidence..."
                      className="module-form-textarea"
                    />
                  </div>
                </div>
              </div>

              <div className="module-modal-footer">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="report-btn-outline"
                >
                  Cancel
                </button>
                <button type="submit" className="report-btn-primary">
                  Save Record
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: View Record Details & Verify/Reject */}
      {selectedRecord && (
        <div className="module-modal-overlay" role="dialog" aria-modal="true">
          <div className="module-modal-box">
            <div className="module-modal-header">
              <div>
                <h3 className="module-modal-title">Record Details ┬╖ {record.name}</h3>
                <span className="text-xs text-gray-500">ID: {selectedRecord.id}</span>
              </div>
              <button
                type="button"
                onClick={() => setSelectedRecord(null)}
                className="module-modal-close"
              >
                <X size={18} />
              </button>
            </div>

            <div className="module-modal-body">
              <div className="flex items-center justify-between pb-3 mb-4 border-b border-gray-200">
                <div>
                  <span className="text-xs text-gray-500 block">Department & Programme</span>
                  <span className="font-semibold text-gray-900 text-sm">
                    {selectedRecord.department} ┬╖ {selectedRecord.programme}
                  </span>
                </div>
                <div>
                  <span
                    className={`module-status-badge ${
                      selectedRecord.status === 'Verified'
                        ? 'verified'
                        : selectedRecord.status === 'Submitted'
                        ? 'submitted'
                        : selectedRecord.status === 'Draft'
                        ? 'draft'
                        : 'rejected'
                    }`}
                  >
                    {selectedRecord.status === 'Verified' && <CheckCircle2 size={12} />}
                    {selectedRecord.status === 'Submitted' && <Clock size={12} />}
                    {selectedRecord.status === 'Draft' && <FileEdit size={12} />}
                    {selectedRecord.status === 'Rejected' && <AlertCircle size={12} />}
                    <span>{selectedRecord.status}</span>
                  </span>
                </div>
              </div>

              {/* Field Values Grid conforming to schema */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4">
                {record.columns.map((col, idx) => {
                  const label = record.fields[idx] || col.key
                  const val =
                    record.id === 17 && col.key === 'number_of_resource_persons'
                      ? selectedRecord.details?.[col.key] ??
                        computeResourcePersonsCount(selectedRecord.details, allCrossRecords)
                      : selectedRecord.details?.[col.key]
                  const formatted = formatDetailValue(val)

                  return (
                    <div key={col.key} className="p-2.5 bg-gray-50 rounded border border-gray-100">
                      <span className="text-[11px] font-bold text-gray-500 uppercase tracking-wider block">
                        {label}
                      </span>
                      <span className="text-sm font-semibold text-gray-800 mt-0.5 block">
                        {formatted}
                      </span>
                    </div>
                  )
                })}
              </div>

              {/* 07 Clubs: Activities fetched from 17 Events + Outreach/Extension + Activity Analysis */}
              {record.id === 7 && selectedClubSummary && (
                <div className="flex flex-col gap-3 mb-4">
                  <div className="p-3 bg-amber-50/40 border border-amber-200 rounded-md">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs font-bold text-gray-800 uppercase tracking-wider">
                        Activities (Events Organised + Outreach / Extension)
                      </span>
                      <span className="text-xs font-semibold text-[#641d31]">
                        {selectedClubSummary.totalActivities} Total
                      </span>
                    </div>
                    {selectedClubSummary.fetchedEvents.length === 0 &&
                    selectedClubSummary.outreachActivities.length === 0 ? (
                      <p className="text-xs text-gray-500">
                        No linked Events (17) or Outreach/Extension activities recorded for this club yet.
                      </p>
                    ) : (
                      <ul className="flex flex-col gap-1.5 text-xs text-gray-700">
                        {selectedClubSummary.fetchedEvents.map((ev) => (
                          <li key={ev.id} className="flex items-center justify-between bg-white px-2.5 py-1.5 rounded border border-amber-100">
                            <div>
                              <span className="font-semibold text-gray-900">
                                {String(ev.details?.event_title || 'Untitled Event')}
                              </span>
                              <span className="text-gray-500 ml-2">
                                ({String(ev.details?.type || 'Event')}) ┬╖ Event #17
                              </span>
                            </div>
                            <span className="text-[11px] font-medium text-gray-600">
                              {ev.details?.start_date ? String(ev.details.start_date) : ev.status}
                            </span>
                          </li>
                        ))}
                        {selectedClubSummary.outreachActivities.map((act, aIdx) => (
                          <li key={`outreach-${aIdx}`} className="flex items-center justify-between bg-white px-2.5 py-1.5 rounded border border-amber-100">
                            <div>
                              <span className="font-semibold text-gray-900">{act.title}</span>
                              <span className="text-gray-500 ml-2">
                                ({act.type || 'Outreach'}) ┬╖ Outreach / Extension
                              </span>
                            </div>
                            <span className="text-[11px] font-medium text-gray-600">
                              {act.date || (act.participants ? `${act.participants} participants` : 'Recorded')}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div className="p-3 bg-gray-50 border border-gray-200 rounded-md">
                    <span className="text-xs font-bold text-gray-800 uppercase tracking-wider block mb-2">
                      Analysis: Types of Activities Conducted
                    </span>
                    {Object.keys(selectedClubSummary.analysis).length === 0 ? (
                      <p className="text-xs text-gray-500">No activity type breakdown available yet.</p>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        {Object.entries(selectedClubSummary.analysis).map(([kind, count]) => (
                          <span
                            key={kind}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-white border border-gray-200 text-xs font-semibold text-gray-800"
                          >
                            <span>{kind}</span>
                            <span className="px-1.5 py-0.5 rounded bg-[#641d31] text-white text-[10px]">
                              {count}
                            </span>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Proof Attachment */}
              <div className="p-3 bg-red-50/40 border border-red-100 rounded-md mb-3">
                <span className="text-xs font-bold text-gray-700 block mb-1">Attached Proof Document</span>
                {selectedRecord.proof ? (
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-gray-600 flex items-center gap-1.5 font-medium">
                      <FileText size={14} className="text-red-800" />
                      {selectedRecord.evidence?.filename || 'proof_document.pdf'}
                    </span>
                    <a
                      href={selectedRecord.proof}
                      target="_blank"
                      rel="noreferrer"
                      className="text-xs text-red-900 font-bold hover:underline flex items-center gap-1"
                    >
                      Open Document <ExternalLink size={12} />
                    </a>
                  </div>
                ) : (
                  <span className="text-xs text-red-700 font-medium flex items-center gap-1">
                    <AlertCircle size={13} /> No proof attached to this record
                  </span>
                )}
              </div>

              {/* Remarks */}
              {selectedRecord.remarks && (
                <div className="p-3 bg-gray-50 border border-gray-200 rounded-md text-xs text-gray-700">
                  <span className="font-bold block text-gray-800 mb-1">Audit Observation:</span>
                  {selectedRecord.remarks}
                </div>
              )}
            </div>

            <div className="module-modal-footer">
              {selectedRecord.status !== 'Verified' && (
                <button
                  type="button"
                  onClick={() => handleVerify(selectedRecord.id)}
                  className="report-btn-primary flex items-center gap-1.5"
                >
                  <Check size={14} />
                  <span>Verify Record</span>
                </button>
              )}
              {selectedRecord.status === 'Submitted' && (
                <button
                  type="button"
                  onClick={() => handleReject(selectedRecord.id)}
                  className="report-btn-outline text-red-700 border-red-300 hover:bg-red-50 flex items-center gap-1.5"
                >
                  <X size={14} />
                  <span>Reject Record</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setSelectedRecord(null)}
                className="report-btn-outline"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
