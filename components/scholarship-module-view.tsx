'use client'

import { useState, useMemo, useEffect, useRef, type FormEvent } from 'react'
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
  Check,
  Award,
  Wallet,
  Users,
} from 'lucide-react'
import type { RecordType } from './accreditation-dictionary'
import { FieldDictionary } from './accreditation-dictionary'
import { shared } from '@/lib/modules'
import { DEMO_RECORDS } from '@/lib/mock-demo-data'
import type { RecordDetail } from '@/lib/accreditation-api'

interface ScholarshipModuleViewProps {
  record: RecordType
  categoryName?: string
  academicYear?: string
  isRealUser?: boolean
  userStaff?: {
    school_id?: number | null
    department_id?: number | null
  } | null
}

interface ScholarshipUiMeta {
  gender_required?: string
  eligibility_category?: string
}

const UI_META_STORAGE_KEY = 'pu_scholarship_ui_meta'
const DEMO_RECORDS_STORAGE_KEY = 'pu_scholarship_demo_records'

const DEMO_SCHOLARSHIP_UI_META: Record<string, ScholarshipUiMeta> = {
  'rec-sch-1': {
    gender_required: 'All',
    eligibility_category: 'SC / ST / OBC / EWS',
  },
}

const HIDDEN_SCHOLARSHIP_KEYS = new Set([
  'sanction_order_no',
  'date_awarded',
  'number_of_beneficiaries',
  'fresh_beneficiaries',
  'renewed_beneficiaries',
])

const LEVEL_OPTIONS = [
  { value: 'Central', label: 'Central' },
  { value: 'State', label: 'State' },
  { value: 'Institute', label: 'Institutional' },
  { value: 'Private', label: 'Private' },
] as const

const TYPE_OPTIONS = ['Merit', 'Need-based', 'Minority', 'Disability'] as const
const PROVIDER_TYPE_OPTIONS = ['Government', 'Institution', 'Private', 'NGO'] as const
const DISBURSEMENT_MODE_OPTIONS = ['Bank transfer', 'Fee waiver', 'Cheque'] as const
const GENDER_REQUIRED_OPTIONS = ['All', 'Female', 'Male', 'Other / Not Disclosed'] as const
const ELIGIBILITY_CATEGORY_OPTIONS = [
  'All',
  'General',
  'SC',
  'ST',
  'OBC',
  'EWS',
  'SC / ST / OBC / EWS',
  'Minority',
  'Disability',
] as const

const DISBURSEMENT_DETAIL_FIELDS = [
  { key: 'disbursement_date', label: 'Disbursement Date' },
  { key: 'disbursement_mode', label: 'Disbursement Mode' },
  { key: 'total_amount_sanctioned', label: 'Total Amount Sanctioned (₹)' },
  { key: 'total_amount_disbursed', label: 'Total Amount Disbursed (₹)' },
] as const

const GENDER_COUNT_FIELDS = [
  { key: 'male_students', label: 'Male Students' },
  { key: 'female_students', label: 'Female Students' },
  { key: 'other_not_disclosed', label: 'Other / Not Disclosed' },
] as const

const CATEGORY_COUNT_FIELDS = [
  { key: 'general', label: 'General' },
  { key: 'sc', label: 'SC' },
  { key: 'st', label: 'ST' },
  { key: 'obc', label: 'OBC' },
  { key: 'ews', label: 'EWS' },
] as const

function normalizeAcademicYear(value?: string | null): string {
  return (value || '').replace(/\s*\(Current\)$/i, '').trim()
}

function formatSchemeLevel(val: unknown): string {
  if (val === undefined || val === null || val === '') return '—'
  const str = String(val)
  return str === 'Institute' ? 'Institutional' : str
}

function formatCurrency(val: unknown): string {
  if (val === undefined || val === null || val === '') return '—'
  const num = Number(val)
  if (!Number.isFinite(num)) return String(val)
  return `₹${num.toLocaleString('en-IN')}`
}

function formatDetailValue(val: unknown): string {
  if (val === undefined || val === null || val === '') return '—'
  if (typeof val === 'boolean') return val ? 'Yes' : 'No'
  return String(val)
}

function loadDemoScholarshipState(): { records: RecordDetail[]; deletedIds: string[] } {
  const baseDemo = DEMO_RECORDS.filter((r) => r.type_id === 6)
  if (typeof window === 'undefined') {
    return { records: baseDemo, deletedIds: [] }
  }

  try {
    const raw = window.localStorage.getItem(DEMO_RECORDS_STORAGE_KEY)
    if (!raw) {
      return { records: baseDemo, deletedIds: [] }
    }

    const parsed: unknown = JSON.parse(raw)
    let savedRecords: RecordDetail[] = []
    let deletedIds: string[] = []

    if (Array.isArray(parsed)) {
      savedRecords = parsed.filter(
        (item): item is RecordDetail =>
          Boolean(item) && typeof item === 'object' && (item as RecordDetail).type_id === 6 && typeof (item as RecordDetail).id === 'string'
      )
    } else if (parsed && typeof parsed === 'object') {
      const obj = parsed as { records?: unknown; deletedIds?: unknown }
      if (Array.isArray(obj.records)) {
        savedRecords = obj.records.filter(
          (item): item is RecordDetail =>
            Boolean(item) && typeof item === 'object' && (item as RecordDetail).type_id === 6 && typeof (item as RecordDetail).id === 'string'
        )
      }
      if (Array.isArray(obj.deletedIds)) {
        deletedIds = obj.deletedIds.filter((id): id is string => typeof id === 'string')
      }
    }

    const deletedSet = new Set(deletedIds)
    const seenIds = new Set<string>()
    const merged: RecordDetail[] = []

    for (const rec of savedRecords) {
      if (!seenIds.has(rec.id) && !deletedSet.has(rec.id)) {
        seenIds.add(rec.id)
        merged.push(rec)
      }
    }

    for (const demoRec of baseDemo) {
      if (!seenIds.has(demoRec.id) && !deletedSet.has(demoRec.id)) {
        seenIds.add(demoRec.id)
        merged.push(demoRec)
      }
    }

    return { records: merged, deletedIds }
  } catch {
    return { records: baseDemo, deletedIds: [] }
  }
}

function loadDemoUiMeta(): Record<string, ScholarshipUiMeta> {
  if (typeof window === 'undefined') {
    return DEMO_SCHOLARSHIP_UI_META
  }
  try {
    const raw = window.localStorage.getItem(UI_META_STORAGE_KEY)
    if (!raw) return DEMO_SCHOLARSHIP_UI_META
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return DEMO_SCHOLARSHIP_UI_META
    }
    return { ...DEMO_SCHOLARSHIP_UI_META, ...(parsed as Record<string, ScholarshipUiMeta>) }
  } catch {
    return DEMO_SCHOLARSHIP_UI_META
  }
}

export function ScholarshipModuleView({
  record,
  categoryName = 'Student Development',
  academicYear = 'AY 2025-26 (Current)',
  isRealUser = false,
  userStaff,
}: ScholarshipModuleViewProps) {
  const [activeTab, setActiveTab] = useState<'records' | 'schema'>('records')
  const [searchTerm, setSearchTerm] = useState('')
  const [statusFilter, setStatusFilter] = useState<'All' | 'Verified' | 'Submitted' | 'Draft' | 'Rejected'>('All')

  const [moduleRecords, setModuleRecords] = useState<RecordDetail[]>([])
  const [uiMetaMap, setUiMetaMap] = useState<Record<string, ScholarshipUiMeta>>({})
  const deletedDemoIdsRef = useRef<string[]>([])
  const [selectedRecord, setSelectedRecord] = useState<RecordDetail | null>(null)
  const [isAddModalOpen, setIsAddModalOpen] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [toastMessage, setToastMessage] = useState<string | null>(null)

  useEffect(() => {
    if (isRealUser) {
      try {
        const stored = typeof window !== 'undefined' ? localStorage.getItem('pu_real_records') : null
        const list: RecordDetail[] = stored ? JSON.parse(stored) : []
        setModuleRecords(list.filter((r) => r.type_id === 6))
      } catch {
        setModuleRecords([])
      }
      try {
        const storedMeta = typeof window !== 'undefined' ? localStorage.getItem(UI_META_STORAGE_KEY) : null
        setUiMetaMap(storedMeta ? JSON.parse(storedMeta) : {})
      } catch {
        setUiMetaMap({})
      }
      deletedDemoIdsRef.current = []
    } else {
      const demoState = loadDemoScholarshipState()
      setModuleRecords(demoState.records)
      deletedDemoIdsRef.current = demoState.deletedIds
      setUiMetaMap(loadDemoUiMeta())
    }
    setSearchTerm('')
    setStatusFilter('All')
    setSelectedRecord(null)
    setIsAddModalOpen(false)
    setFormError(null)
  }, [record.id, isRealUser])

  const persistRealRecords = (updatedModuleList: RecordDetail[]) => {
    if (!isRealUser) return
    try {
      const stored = localStorage.getItem('pu_real_records')
      const all: RecordDetail[] = stored ? JSON.parse(stored) : []
      const others = all.filter((r) => r.type_id !== 6)
      localStorage.setItem('pu_real_records', JSON.stringify([...updatedModuleList, ...others]))
      window.dispatchEvent(new Event('pu_records_changed'))
    } catch {}
  }

  const persistDemoRecords = (updatedModuleList: RecordDetail[], deletedIds: string[]) => {
    if (isRealUser || typeof window === 'undefined') return
    try {
      window.localStorage.setItem(
        DEMO_RECORDS_STORAGE_KEY,
        JSON.stringify({ records: updatedModuleList, deletedIds })
      )
    } catch {}
  }

  const persistRecords = (updatedModuleList: RecordDetail[], deletedIds = deletedDemoIdsRef.current) => {
    if (isRealUser) {
      persistRealRecords(updatedModuleList)
    } else {
      persistDemoRecords(updatedModuleList, deletedIds)
    }
  }

  const persistUiMeta = (updatedMeta: Record<string, ScholarshipUiMeta>) => {
    if (typeof window === 'undefined') return
    try {
      window.localStorage.setItem(UI_META_STORAGE_KEY, JSON.stringify(updatedMeta))
    } catch {}
  }

  useEffect(() => {
    if (!toastMessage) return
    const timer = setTimeout(() => setToastMessage(null), 3500)
    return () => clearTimeout(timer)
  }, [toastMessage])

  const activeAcademicYear = normalizeAcademicYear(academicYear)

  const yearScopedRecords = useMemo(() => {
    if (!activeAcademicYear || activeAcademicYear.toLowerCase() === 'all years') {
      return moduleRecords
    }
    return moduleRecords.filter((row) => {
      const rowYear = normalizeAcademicYear(row.academic_year)
      return Boolean(rowYear) && rowYear === activeAcademicYear
    })
  }, [moduleRecords, activeAcademicYear])

  const stats = useMemo(() => {
    const total = yearScopedRecords.length
    const verified = yearScopedRecords.filter((r) => r.status === 'Verified').length
    const submitted = yearScopedRecords.filter((r) => r.status === 'Submitted').length
    const draft = yearScopedRecords.filter((r) => r.status === 'Draft').length
    const rejected = yearScopedRecords.filter((r) => r.status === 'Rejected').length
    return { total, verified, submitted, draft, rejected }
  }, [yearScopedRecords])

  const filteredRecords = useMemo(() => {
    return yearScopedRecords.filter((row) => {
      if (statusFilter !== 'All' && row.status !== statusFilter) return false
      if (!searchTerm.trim()) return true
      const query = searchTerm.toLowerCase()
      const uiMeta = uiMetaMap[row.id] || {}
      const levelDisplay = formatSchemeLevel(row.details?.scheme_level).toLowerCase()
      const detailsValues = Object.entries(row.details || {})
        .filter(([k]) => !HIDDEN_SCHOLARSHIP_KEYS.has(k))
        .map(([, v]) => String(v).toLowerCase())
        .join(' ')
      const meta = `${row.programme || ''} ${row.department || ''} ${row.status} ${row.remarks || ''} ${levelDisplay} ${uiMeta.gender_required || ''} ${uiMeta.eligibility_category || ''}`.toLowerCase()
      return detailsValues.includes(query) || meta.includes(query)
    })
  }, [yearScopedRecords, statusFilter, searchTerm, uiMetaMap])

  const visibleColumns = useMemo(
    () => record.columns.filter((col) => !HIDDEN_SCHOLARSHIP_KEYS.has(col.key)),
    [record.columns]
  )

  const handleVerify = (recId: string) => {
    const updated = moduleRecords.map((r) =>
      r.id === recId ? { ...r, status: 'Verified' as const } : r
    )
    setModuleRecords(updated)
    persistRecords(updated)
    if (selectedRecord?.id === recId) {
      setSelectedRecord((prev) => (prev ? { ...prev, status: 'Verified' as const } : null))
    }
    setToastMessage('Record marked as Verified by IQAC Coordinator.')
  }

  const handleReject = (recId: string) => {
    const reason = window.prompt(
      'Enter rejection remark/observation for this record:',
      'Please attach supporting verification certificate.'
    )
    if (reason === null) return

    const updated = moduleRecords.map((r) =>
      r.id === recId ? { ...r, status: 'Rejected' as const, remarks: reason } : r
    )
    setModuleRecords(updated)
    persistRecords(updated)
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
    if (!isRealUser && !deletedDemoIdsRef.current.includes(recId)) {
      deletedDemoIdsRef.current = [...deletedDemoIdsRef.current, recId]
    }
    setModuleRecords(updated)
    persistRecords(updated, deletedDemoIdsRef.current)

    const nextMeta = { ...uiMetaMap }
    delete nextMeta[recId]
    setUiMetaMap(nextMeta)
    persistUiMeta(nextMeta)

    if (selectedRecord?.id === recId) setSelectedRecord(null)
    setToastMessage('Record removed from module.')
  }

  const handleAddSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setFormError(null)
    const formData = new FormData(e.currentTarget)

    const schemeName = String(formData.get('scheme_name') || '').trim()
    if (!schemeName) {
      setFormError('Scheme Name is required.')
      return
    }

    // Only populate catalog-recognized columns; never include UI-only or hidden fields in details
    const newDetails: Record<string, unknown> = {}

    for (const col of visibleColumns) {
      const rawVal = formData.get(col.key)
      const val = typeof rawVal === 'string' ? rawVal.trim() : rawVal
      if (val !== null && val !== '') {
        if (col.type === 'integer' || col.type === 'smallint') {
          const parsedInt = Number(val)
          if (!Number.isInteger(parsedInt) || parsedInt < 0) {
            setFormError(`${col.key.replace(/_/g, ' ')} must be a non-negative whole number.`)
            return
          }
          newDetails[col.key] = parsedInt
        } else if (col.type.startsWith('numeric')) {
          const parsedNum = Number(val)
          if (!Number.isFinite(parsedNum) || parsedNum < 0) {
            setFormError(`${col.key.replace(/_/g, ' ')} must be a valid non-negative number.`)
            return
          }
          newDetails[col.key] = parsedNum
        } else {
          newDetails[col.key] = String(val)
        }
      }
    }

    const genderRequired = String(formData.get('gender_required') || '').trim()
    const eligibilityCategory = String(formData.get('eligibility_category') || '').trim()

    const proofFile = String(formData.get('proof_file') || '').trim()
    const statusVal = (formData.get('status') as 'Submitted' | 'Draft') || 'Submitted'
    const remarksVal = String(formData.get('remarks') || '')
    const deptVal = String(formData.get('department') || 'Computer Engineering (COMP)')
    const progVal = String(formData.get('programme') || 'B.Tech Computer Engineering')

    const newId = `rec-sch-${Date.now()}`
    const newRecord: RecordDetail = {
      id: newId,
      type_id: 6,
      type_name: record.name,
      academic_year_id: 1,
      academic_year: activeAcademicYear || 'AY 2025-26',
      school_id: userStaff?.school_id || 1,
      school: 'School of Engineering',
      department_id: userStaff?.department_id || 1,
      department: deptVal,
      programme_id: 1,
      programme: progVal,
      status: statusVal,
      actions: ['view', 'export'],
      proof: proofFile ? `https://pillai.edu.in/evidence/${proofFile}` : null,
      remarks: remarksVal,
      can_see_restricted: true,
      evidence: proofFile ? { filename: proofFile } : null,
      links: [],
      details: newDetails,
    }

    const updated = [newRecord, ...moduleRecords.filter((r) => r.id !== newId)]
    setModuleRecords(updated)
    persistRecords(updated)

    if (genderRequired || eligibilityCategory) {
      const nextMeta: Record<string, ScholarshipUiMeta> = {
        ...uiMetaMap,
        [newId]: {
          gender_required: genderRequired || 'All',
          eligibility_category: eligibilityCategory || 'All',
        },
      }
      setUiMetaMap(nextMeta)
      persistUiMeta(nextMeta)
    }

    setIsAddModalOpen(false)
    setToastMessage(`New record added successfully to ${record.name}.`)
  }

  const handleExportCsv = () => {
    const escapeCell = (val: unknown) => {
      if (val === null || val === undefined) return ''
      return `"${String(val).replace(/"/g, '""')}"`
    }

    const headers = [
      'Record ID',
      'Academic Year',
      'Status',
      'Department',
      'Programme',
      ...visibleColumns.map((col) => col.key),
      'Proof Document',
      'Remarks',
    ]

    const rows = filteredRecords.map((r) => {
      const colValues = visibleColumns.map((col) => {
        const val = r.details?.[col.key]
        if (col.key === 'scheme_level') return escapeCell(formatSchemeLevel(val))
        return escapeCell(val)
      })

      return [
        escapeCell(r.id),
        escapeCell(r.academic_year || ''),
        escapeCell(r.status),
        escapeCell(r.department || ''),
        escapeCell(r.programme || ''),
        ...colValues,
        escapeCell(r.proof || ''),
        escapeCell(r.remarks || ''),
      ].join(',')
    })

    const csvContent = '\uFEFF' + [headers.map(escapeCell).join(','), ...rows].join('\n')
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.setAttribute('href', url)
    link.setAttribute('download', `scholarships_records_${activeAcademicYear.replace(/[^a-zA-Z0-9]/g, '_')}.csv`)
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  const badgeFormatted = String(record.id).padStart(2, '0')

  return (
    <section className="module-view-container" aria-labelledby="module-view-title">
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
            PostgreSQL Table: <code>accreditation.{record.table}</code> · Active Year: <strong>{activeAcademicYear}</strong>
          </p>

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
            onClick={() => {
              setFormError(null)
              setIsAddModalOpen(true)
            }}
            className="report-btn-primary flex items-center gap-1.5"
            title="Add a new scholarship record"
          >
            <Plus size={15} />
            <span>Add Record</span>
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="report-btn-outline flex items-center gap-1.5"
            title="Export CSV of filtered scholarship records"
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
          <span>Records Workbench ({filteredRecords.length} Records)</span>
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
            {/* Control Bar */}
            <div className="module-view-controls flex-wrap">
              <div className="module-search-wrapper">
                <Search className="module-search-icon" size={15} />
                <input
                  type="text"
                  placeholder="Search scholarships by scheme, level, type, provider..."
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

            {/* Scholarship Data Table */}
            <div className="module-data-table-card">
              <div className="overflow-x-auto">
                <table className="module-data-table">
                  <thead>
                    <tr>
                      <th style={{ width: '40px' }}>#</th>
                      <th>Scheme Name</th>
                      <th>Level</th>
                      <th>Type</th>
                      <th>Provider Type</th>
                      <th>Provider Name</th>
                      <th>Total Amount Sanctioned</th>
                      <th>Gender Required</th>
                      <th>Category</th>
                      <th>Proof & Evidence</th>
                      <th>Status</th>
                      <th style={{ textAlign: 'right' }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredRecords.length > 0 ? (
                      filteredRecords.map((row, idx) => {
                        const uiMeta = uiMetaMap[row.id] || {}
                        return (
                          <tr key={row.id}>
                            <td style={{ color: '#8c7d83', fontWeight: 600 }}>{idx + 1}</td>
                            <td>
                              <span className="font-semibold text-gray-900">
                                {formatDetailValue(row.details?.scheme_name)}
                              </span>
                            </td>
                            <td>
                              <span className="font-medium text-gray-800">
                                {formatSchemeLevel(row.details?.scheme_level)}
                              </span>
                            </td>
                            <td>
                              <span className="font-medium text-gray-800">
                                {formatDetailValue(row.details?.scholarship_type)}
                              </span>
                            </td>
                            <td>
                              <span className="font-medium text-gray-800">
                                {formatDetailValue(row.details?.provider_type)}
                              </span>
                            </td>
                            <td>
                              <span className="font-medium text-gray-800">
                                {formatDetailValue(row.details?.provider_name)}
                              </span>
                            </td>
                            <td>
                              <span className="font-semibold text-gray-900">
                                {formatCurrency(row.details?.total_amount_sanctioned)}
                              </span>
                            </td>
                            <td>
                              <span className="text-gray-700">
                                {formatDetailValue(uiMeta.gender_required || 'All')}
                              </span>
                            </td>
                            <td>
                              <span className="text-gray-700">
                                {formatDetailValue(uiMeta.eligibility_category || 'All')}
                              </span>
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
                                  title="View More Scholarship Details"
                                >
                                  <Eye size={12} />
                                  <span>View More</span>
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
                        )
                      })
                    ) : (
                      <tr>
                        <td colSpan={12}>
                          <div className="module-empty-state">
                            <Table className="module-empty-icon" size={32} />
                            <h3 className="font-semibold text-gray-700 mb-1">No scholarship records found</h3>
                            <p className="text-xs text-gray-500 mb-3">
                              {searchTerm || statusFilter !== 'All'
                                ? `No scholarship records match your filters for ${activeAcademicYear}.`
                                : `No scholarship records entered yet for ${activeAcademicYear}.`}
                            </p>
                            <button
                              type="button"
                              onClick={() => {
                                setFormError(null)
                                setIsAddModalOpen(true)
                              }}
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

      {/* Modal: Add New Scholarship Record */}
      {isAddModalOpen && (
        <div className="module-modal-overlay" role="dialog" aria-modal="true">
          <div className="module-modal-box">
            <div className="module-modal-header">
              <h3 className="module-modal-title">
                Add Record · {record.name} ({badgeFormatted})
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
                {formError && (
                  <div
                    className="mb-3 p-2.5 bg-red-50 border border-red-200 rounded text-xs font-medium text-red-800 flex items-center gap-1.5"
                    role="alert"
                  >
                    <AlertCircle size={14} />
                    <span>{formError}</span>
                  </div>
                )}

                <div className="module-form-grid">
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

                  {/* Primary Scholarship Fields */}
                  <div className="module-form-group">
                    <label className="module-form-label">Scheme Name *</label>
                    <input
                      type="text"
                      name="scheme_name"
                      required
                      placeholder="e.g. Post-Matric Scholarship"
                      className="module-form-input"
                    />
                  </div>

                  <div className="module-form-group">
                    <label className="module-form-label">Level</label>
                    <select name="scheme_level" className="module-form-select" defaultValue="">
                      <option value="">Select level</option>
                      {LEVEL_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="module-form-group">
                    <label className="module-form-label">Type</label>
                    <select name="scholarship_type" className="module-form-select" defaultValue="">
                      <option value="">Select type</option>
                      {TYPE_OPTIONS.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="module-form-group">
                    <label className="module-form-label">Provider Type</label>
                    <select name="provider_type" className="module-form-select" defaultValue="">
                      <option value="">Select provider type</option>
                      {PROVIDER_TYPE_OPTIONS.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="module-form-group">
                    <label className="module-form-label">Provider Name</label>
                    <input
                      type="text"
                      name="provider_name"
                      placeholder="e.g. Directorate of Technical Education"
                      className="module-form-input"
                    />
                  </div>

                  <div className="module-form-group">
                    <label className="module-form-label">Total Amount Sanctioned (₹)</label>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      name="total_amount_sanctioned"
                      placeholder="e.g. 4250000"
                      className="module-form-input"
                    />
                  </div>

                  {/* UI-only Eligibility Fields */}
                  <div className="module-form-group">
                    <label className="module-form-label">Gender Required (UI-only)</label>
                    <select name="gender_required" className="module-form-select" defaultValue="All">
                      {GENDER_REQUIRED_OPTIONS.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="module-form-group">
                    <label className="module-form-label">Category (Eligibility, UI-only)</label>
                    <select name="eligibility_category" className="module-form-select" defaultValue="All">
                      {ELIGIBILITY_CATEGORY_OPTIONS.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Disbursement Details */}
                  <div className="module-form-group">
                    <label className="module-form-label">Disbursement Date</label>
                    <input type="date" name="disbursement_date" className="module-form-input" />
                  </div>

                  <div className="module-form-group">
                    <label className="module-form-label">Disbursement Mode</label>
                    <select name="disbursement_mode" className="module-form-select" defaultValue="">
                      <option value="">Select mode</option>
                      {DISBURSEMENT_MODE_OPTIONS.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="module-form-group">
                    <label className="module-form-label">Total Amount Disbursed (₹)</label>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      name="total_amount_disbursed"
                      placeholder="e.g. 4250000"
                      className="module-form-input"
                    />
                  </div>

                  {/* Gender Counts */}
                  {GENDER_COUNT_FIELDS.map((field) => (
                    <div key={field.key} className="module-form-group">
                      <label className="module-form-label">{field.label}</label>
                      <input
                        type="number"
                        min={0}
                        step={1}
                        name={field.key}
                        placeholder="0"
                        className="module-form-input"
                      />
                    </div>
                  ))}

                  {/* Category-wise Counts */}
                  {CATEGORY_COUNT_FIELDS.map((field) => (
                    <div key={field.key} className="module-form-group">
                      <label className="module-form-label">{field.label} (category-wise count)</label>
                      <input
                        type="text"
                        name={field.key}
                        placeholder="e.g. 12"
                        className="module-form-input"
                      />
                    </div>
                  ))}

                  <div className="module-form-group">
                    <label className="module-form-label">Proof Document Filename (PDF)</label>
                    <input
                      type="text"
                      name="proof_file"
                      placeholder="e.g. mahadbt_disbursement_statement.pdf"
                      defaultValue={`proof_${record.table}_evidence.pdf`}
                      className="module-form-input"
                    />
                  </div>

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

      {/* Modal: View More Scholarship Details */}
      {selectedRecord && (
        <div className="module-modal-overlay" role="dialog" aria-modal="true">
          <div className="module-modal-box">
            <div className="module-modal-header">
              <div>
                <h3 className="module-modal-title">
                  Scholarship Details · {formatDetailValue(selectedRecord.details?.scheme_name)}
                </h3>
                <span className="text-xs text-gray-500">
                  ID: {selectedRecord.id} · {selectedRecord.academic_year || activeAcademicYear}
                </span>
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
                    {selectedRecord.department} · {selectedRecord.programme}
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

              {/* Group 1: Scheme & Eligibility Overview */}
              <div className="mb-4">
                <h4 className="text-xs font-bold uppercase tracking-wider text-gray-700 mb-2 flex items-center gap-1.5">
                  <Award size={13} className="text-red-800" />
                  <span>Scheme & Eligibility Overview</span>
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="p-2.5 bg-gray-50 rounded border border-gray-100">
                    <span className="text-[11px] font-bold text-gray-500 uppercase tracking-wider block">
                      Scheme Name
                    </span>
                    <span className="text-sm font-semibold text-gray-800 mt-0.5 block">
                      {formatDetailValue(selectedRecord.details?.scheme_name)}
                    </span>
                  </div>
                  <div className="p-2.5 bg-gray-50 rounded border border-gray-100">
                    <span className="text-[11px] font-bold text-gray-500 uppercase tracking-wider block">
                      Level
                    </span>
                    <span className="text-sm font-semibold text-gray-800 mt-0.5 block">
                      {formatSchemeLevel(selectedRecord.details?.scheme_level)}
                    </span>
                  </div>
                  <div className="p-2.5 bg-gray-50 rounded border border-gray-100">
                    <span className="text-[11px] font-bold text-gray-500 uppercase tracking-wider block">
                      Type
                    </span>
                    <span className="text-sm font-semibold text-gray-800 mt-0.5 block">
                      {formatDetailValue(selectedRecord.details?.scholarship_type)}
                    </span>
                  </div>
                  <div className="p-2.5 bg-gray-50 rounded border border-gray-100">
                    <span className="text-[11px] font-bold text-gray-500 uppercase tracking-wider block">
                      Provider Type
                    </span>
                    <span className="text-sm font-semibold text-gray-800 mt-0.5 block">
                      {formatDetailValue(selectedRecord.details?.provider_type)}
                    </span>
                  </div>
                  <div className="p-2.5 bg-gray-50 rounded border border-gray-100">
                    <span className="text-[11px] font-bold text-gray-500 uppercase tracking-wider block">
                      Provider Name
                    </span>
                    <span className="text-sm font-semibold text-gray-800 mt-0.5 block">
                      {formatDetailValue(selectedRecord.details?.provider_name)}
                    </span>
                  </div>
                  <div className="p-2.5 bg-gray-50 rounded border border-gray-100">
                    <span className="text-[11px] font-bold text-gray-500 uppercase tracking-wider block">
                      Gender Required
                    </span>
                    <span className="text-sm font-semibold text-gray-800 mt-0.5 block">
                      {formatDetailValue(uiMetaMap[selectedRecord.id]?.gender_required || 'All')}
                    </span>
                  </div>
                  <div className="p-2.5 bg-gray-50 rounded border border-gray-100">
                    <span className="text-[11px] font-bold text-gray-500 uppercase tracking-wider block">
                      Category (Eligibility)
                    </span>
                    <span className="text-sm font-semibold text-gray-800 mt-0.5 block">
                      {formatDetailValue(uiMetaMap[selectedRecord.id]?.eligibility_category || 'All')}
                    </span>
                  </div>
                </div>
              </div>

              {/* Group 2: Disbursement Details */}
              <div className="mb-4">
                <h4 className="text-xs font-bold uppercase tracking-wider text-gray-700 mb-2 flex items-center gap-1.5">
                  <Wallet size={13} className="text-red-800" />
                  <span>Disbursement Details</span>
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {DISBURSEMENT_DETAIL_FIELDS.map((field) => {
                    const raw = selectedRecord.details?.[field.key]
                    const formatted =
                      field.key === 'total_amount_sanctioned' || field.key === 'total_amount_disbursed'
                        ? formatCurrency(raw)
                        : formatDetailValue(raw)
                    return (
                      <div key={field.key} className="p-2.5 bg-gray-50 rounded border border-gray-100">
                        <span className="text-[11px] font-bold text-gray-500 uppercase tracking-wider block">
                          {field.label}
                        </span>
                        <span className="text-sm font-semibold text-gray-800 mt-0.5 block">
                          {formatted}
                        </span>
                      </div>
                    )
                  })}
                </div>
              </div>

              {/* Group 3: Gender Counts */}
              <div className="mb-4">
                <h4 className="text-xs font-bold uppercase tracking-wider text-gray-700 mb-2 flex items-center gap-1.5">
                  <Users size={13} className="text-red-800" />
                  <span>Gender Counts</span>
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {GENDER_COUNT_FIELDS.map((field) => (
                    <div key={field.key} className="p-2.5 bg-gray-50 rounded border border-gray-100">
                      <span className="text-[11px] font-bold text-gray-500 uppercase tracking-wider block">
                        {field.label}
                      </span>
                      <span className="text-sm font-semibold text-gray-800 mt-0.5 block">
                        {formatDetailValue(selectedRecord.details?.[field.key])}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Group 4: Category-wise Counts */}
              <div className="mb-4">
                <h4 className="text-xs font-bold uppercase tracking-wider text-gray-700 mb-2">
                  Category-wise Counts
                </h4>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                  {CATEGORY_COUNT_FIELDS.map((field) => (
                    <div key={field.key} className="p-2.5 bg-gray-50 rounded border border-gray-100">
                      <span className="text-[11px] font-bold text-gray-500 uppercase tracking-wider block">
                        {field.label}
                      </span>
                      <span className="text-sm font-semibold text-gray-800 mt-0.5 block">
                        {formatDetailValue(selectedRecord.details?.[field.key])}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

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
