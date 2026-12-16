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
  LockKeyhole,
  Check,
  Building2,
  Briefcase,
  Calendar,
} from 'lucide-react'
import type { RecordType } from './accreditation-dictionary'
import { FieldDictionary } from './accreditation-dictionary'
import { shared } from '@/lib/modules'
import { DEMO_DIRECTORY, DEMO_RECORDS } from '@/lib/mock-demo-data'
import {
  api,
  apiResponse,
  downloadFile,
  errorMessage,
  type Directory,
  type RecordDetail,
  type RecordRow,
  type StaffProfile,
} from '@/lib/accreditation-api'

interface PlacementModuleViewProps {
  record: RecordType
  categoryName?: string
  academicYear?: string
  isRealUser?: boolean
  userStaff?: StaffProfile | null
  token?: string
}

const ALLOWED_EVIDENCE_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'text/plain',
])
const MAX_EVIDENCE_BYTES = 3145728
const DEMO_RECORDS_STORAGE_KEY = 'pu_placement_demo_records'

const PLACEMENT_TABLE_COLUMNS = [
  { key: 'student_name', label: 'Student Name' },
  { key: 'admission_no', label: 'Admission No.' },
  { key: 'student_gender', label: 'Gender' },
  { key: 'company_name', label: 'Company Name' },
  { key: 'job_role', label: 'Job Role' },
  { key: 'package', label: 'Package (LPA)' },
] as const

const COMPANY_DETAIL_FIELDS = [
  { key: 'company_location', label: 'Company Location' },
  { key: 'company_sector', label: 'Company Sector' },
  { key: 'company_type', label: 'Company Type' },
] as const

const PLACEMENT_DETAIL_FIELDS = [
  { key: 'package_type', label: 'Package Type' },
  { key: 'offer_type', label: 'Offer Type' },
  { key: 'offer_date', label: 'Offer Date' },
  { key: 'joining_status', label: 'Joining Status' },
  { key: 'joining_date', label: 'Joining Date' },
] as const

const STUDENT_SUMMARY_FIELDS = [
  { key: 'student_name', label: 'Student Name' },
  { key: 'admission_no', label: 'Admission No.' },
  { key: 'student_gender', label: 'Gender' },
  { key: 'programme_completed', label: 'Programme Completed' },
  { key: 'graduation_year', label: 'Graduation Year' },
  { key: 'company_name', label: 'Company Name' },
  { key: 'job_role', label: 'Job Role' },
  { key: 'package', label: 'Package (LPA)' },
  { key: 'internship_converted_to_offer', label: 'Internship Converted to Offer' },
] as const

function normalizeAcademicYear(value?: string | null): string {
  return (value || '').replace(/\s*\(Current\)$/i, '').trim()
}

function formatDetailValue(val: unknown): string {
  if (val === undefined || val === null || val === '') return '—'
  if (typeof val === 'boolean') return val ? 'Yes' : 'No'
  return String(val)
}

async function fileToBase64(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const segments: string[] = []
  for (let index = 0; index < bytes.length; index += 16384) {
    segments.push(String.fromCharCode(...bytes.subarray(index, index + 16384)))
  }
  return btoa(segments.join(''))
}

function resolveEvidenceMimeType(file: File): string {
  if (file.type && ALLOWED_EVIDENCE_TYPES.has(file.type)) {
    return file.type
  }
  const lower = file.name.toLowerCase()
  if (lower.endsWith('.pdf')) return 'application/pdf'
  if (lower.endsWith('.png')) return 'image/png'
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg'
  if (lower.endsWith('.txt')) return 'text/plain'
  return file.type
}

function loadDemoPlacementState(): { records: RecordDetail[]; deletedIds: string[] } {
  const baseDemo = DEMO_RECORDS.filter((r) => r.type_id === 2)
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
          Boolean(item) &&
          typeof item === 'object' &&
          (item as RecordDetail).type_id === 2 &&
          typeof (item as RecordDetail).id === 'string'
      )
    } else if (parsed && typeof parsed === 'object') {
      const obj = parsed as { records?: unknown; deletedIds?: unknown }
      if (Array.isArray(obj.records)) {
        savedRecords = obj.records.filter(
          (item): item is RecordDetail =>
            Boolean(item) &&
            typeof item === 'object' &&
            (item as RecordDetail).type_id === 2 &&
            typeof (item as RecordDetail).id === 'string'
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

export function PlacementModuleView({
  record,
  categoryName = 'Student Development',
  academicYear = 'AY 2025-26 (Current)',
  isRealUser = false,
  userStaff,
  token = '',
}: PlacementModuleViewProps) {
  const [activeTab, setActiveTab] = useState<'records' | 'schema'>('records')
  const [searchTerm, setSearchTerm] = useState('')
  const [statusFilter, setStatusFilter] = useState<'All' | 'Verified' | 'Submitted' | 'Draft' | 'Rejected'>('All')
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')

  const [moduleRecords, setModuleRecords] = useState<RecordDetail[]>([])
  const deletedDemoIdsRef = useRef<string[]>([])
  const [directory, setDirectory] = useState<Directory>(DEMO_DIRECTORY)
  const [selectedDepartmentId, setSelectedDepartmentId] = useState<number>(0)
  const [selectedProgrammeId, setSelectedProgrammeId] = useState<string>('')
  const [isLoadingRecords, setIsLoadingRecords] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [selectedRecord, setSelectedRecord] = useState<RecordDetail | null>(null)
  const [isAddModalOpen, setIsAddModalOpen] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [toastMessage, setToastMessage] = useState<string | null>(null)

  const getDefaultDepartmentId = (dir: Directory): number => {
    if (userStaff?.department_id && dir.departments.some((d) => d.id === userStaff.department_id)) {
      return userStaff.department_id
    }
    if (userStaff?.school_id) {
      const schoolDept = dir.departments.find((d) => d.school_id === userStaff.school_id)
      if (schoolDept) return schoolDept.id
    }
    return dir.departments[0]?.id || 0
  }

  const syncMasterDefaults = (dir: Directory) => {
    const deptId = getDefaultDepartmentId(dir)
    setSelectedDepartmentId(deptId)
    const firstProg = dir.programmes.find((p) => p.department_id === deptId)
    setSelectedProgrammeId(firstProg ? String(firstProg.id) : '')
  }

  const effectiveToken =
    token || (typeof window !== 'undefined' ? localStorage.getItem('accredify_token') || '' : '')
  const effectiveIsRealUser = Boolean(
    isRealUser || (effectiveToken && !effectiveToken.startsWith('demo-'))
  )

  const loadRealPlacementRecords = async (authToken: string) => {
    if (!authToken) return
    setIsLoadingRecords(true)
    setLoadError(null)
    try {
      const dirData = await api<Directory>('/api/directory', authToken)
      setDirectory(dirData)

      const listData = await api<{ items: RecordRow[]; has_more: boolean }>(
        '/api/records?type_id=2&limit=100',
        authToken
      )

      const detailedRecords = await Promise.all(
        listData.items.map(async (item) => {
          const detail = await api<RecordDetail>(`/api/records/${item.id}`, authToken)
          const matchedProg =
            detail.programme_id !== null && detail.programme_id !== undefined
              ? dirData.programmes.find((p) => p.id === detail.programme_id)?.name
              : undefined
          const matchedSchool = dirData.schools.find((s) => s.id === detail.school_id)?.name
          const matchedDept = dirData.departments.find((d) => d.id === detail.department_id)?.name
          const matchedYear = dirData.years.find((y) => y.id === detail.academic_year_id)?.label

          return {
            ...detail,
            school: item.school || detail.school || matchedSchool,
            department: item.department || detail.department || matchedDept,
            academic_year: item.academic_year || detail.academic_year || matchedYear,
            programme: detail.programme || matchedProg,
          }
        })
      )

      setModuleRecords(detailedRecords)
      setSelectedRecord((prev) =>
        prev ? detailedRecords.find((r) => r.id === prev.id) || null : null
      )
    } catch (err) {
      setLoadError(errorMessage(err))
    } finally {
      setIsLoadingRecords(false)
    }
  }

  useEffect(() => {
    console.info('[Placement] Init effect', {
      isRealUserProp: isRealUser,
      effectiveIsRealUser,
      hasToken: Boolean(effectiveToken),
      tokenMode: !effectiveToken
        ? 'none'
        : effectiveToken.startsWith('demo-')
        ? 'demo'
        : 'real',
    })
    if (effectiveIsRealUser) {
      deletedDemoIdsRef.current = []
      if (effectiveToken) {
        void loadRealPlacementRecords(effectiveToken)
      } else {
        setModuleRecords([])
      }
    } else {
      const demoState = loadDemoPlacementState()
      setDirectory(DEMO_DIRECTORY)
      setModuleRecords(demoState.records)
      deletedDemoIdsRef.current = demoState.deletedIds
      setLoadError(null)
    }
    setSearchTerm('')
    setStatusFilter('All')
    setStartDate('')
    setEndDate('')
    setSelectedRecord(null)
    setIsAddModalOpen(false)
    setFormError(null)
  }, [record.id, effectiveIsRealUser, effectiveToken])

  useEffect(() => {
    if (!toastMessage) return
    const timer = setTimeout(() => setToastMessage(null), 3500)
    return () => clearTimeout(timer)
  }, [toastMessage])

  const activeAcademicYear = normalizeAcademicYear(academicYear)

  // Records scoped to the selected global Academic Year
  const yearScopedRecords = useMemo(() => {
    if (!activeAcademicYear || activeAcademicYear.toLowerCase() === 'all years') {
      return moduleRecords
    }
    return moduleRecords.filter((row) => {
      const rowYear = normalizeAcademicYear(row.academic_year)
      return Boolean(rowYear) && rowYear === activeAcademicYear
    })
  }, [moduleRecords, activeAcademicYear])

  // KPI stats for the active academic year
  const stats = useMemo(() => {
    const total = yearScopedRecords.length
    const verified = yearScopedRecords.filter((r) => r.status === 'Verified').length
    const submitted = yearScopedRecords.filter((r) => r.status === 'Submitted').length
    const draft = yearScopedRecords.filter((r) => r.status === 'Draft').length
    const rejected = yearScopedRecords.filter((r) => r.status === 'Rejected').length
    return { total, verified, submitted, draft, rejected }
  }, [yearScopedRecords])

  // Apply status, offer_date range, and keyword search filters
  const filteredRecords = useMemo(() => {
    return yearScopedRecords.filter((row) => {
      if (statusFilter !== 'All' && row.status !== statusFilter) return false

      if (startDate || endDate) {
        const rawOfferDate = row.details?.offer_date
        const offerDate = typeof rawOfferDate === 'string' ? rawOfferDate.trim() : ''
        if (!offerDate) return false
        if (startDate && offerDate < startDate) return false
        if (endDate && offerDate > endDate) return false
      }

      if (!searchTerm.trim()) return true
      const query = searchTerm.toLowerCase()
      const detailsValues = Object.values(row.details || {})
        .map((v) => String(v).toLowerCase())
        .join(' ')
      const meta = `${row.programme || ''} ${row.department || ''} ${row.status} ${row.remarks || ''}`.toLowerCase()
      return detailsValues.includes(query) || meta.includes(query)
    })
  }, [yearScopedRecords, statusFilter, startDate, endDate, searchTerm])

  const persistDemoRecords = (updatedModuleList: RecordDetail[], deletedIds = deletedDemoIdsRef.current) => {
    if (effectiveIsRealUser || typeof window === 'undefined') return
    try {
      window.localStorage.setItem(
        DEMO_RECORDS_STORAGE_KEY,
        JSON.stringify({ records: updatedModuleList, deletedIds })
      )
    } catch {}
  }

  const openAddModal = () => {
    setFormError(null)
    syncMasterDefaults(directory)
    setIsAddModalOpen(true)
  }

  const handleDownloadEvidence = async (rec: RecordDetail) => {
    if (!rec.evidence) return
    if (!effectiveIsRealUser) {
      if (rec.proof) window.open(rec.proof, '_blank', 'noreferrer')
      return
    }
    if (!effectiveToken) {
      setToastMessage('Authentication token missing. Please sign in again.')
      return
    }
    try {
      const response = await apiResponse(`/api/records/${rec.id}/evidence`, effectiveToken)
      downloadFile(await response.blob(), rec.evidence.filename)
    } catch (err) {
      setToastMessage(errorMessage(err))
    }
  }

  const handleVerify = async (recId: string) => {
    if (!effectiveIsRealUser) {
      const updated = moduleRecords.map((r) =>
        r.id === recId ? { ...r, status: 'Verified' as const } : r
      )
      setModuleRecords(updated)
      persistDemoRecords(updated)
      if (selectedRecord?.id === recId) {
        setSelectedRecord((prev) => (prev ? { ...prev, status: 'Verified' as const } : null))
      }
      setToastMessage('Record marked as Verified by IQAC Coordinator.')
      return
    }

    if (!effectiveToken) {
      setToastMessage('Authentication token missing. Please sign in again.')
      return
    }

    try {
      await api(`/api/records/${recId}/verify`, effectiveToken, { method: 'POST' })
      await loadRealPlacementRecords(effectiveToken)
      setToastMessage('Record marked as Verified.')
    } catch (err) {
      setToastMessage(errorMessage(err))
    }
  }

  const handleReject = async (recId: string) => {
    const reason = window.prompt(
      'Enter rejection remark/observation for this record:',
      'Please attach supporting verification certificate.'
    )
    if (reason === null) return
    if (!reason.trim()) {
      setToastMessage('A rejection reason is required.')
      return
    }

    if (!effectiveIsRealUser) {
      const updated = moduleRecords.map((r) =>
        r.id === recId ? { ...r, status: 'Rejected' as const, remarks: reason } : r
      )
      setModuleRecords(updated)
      persistDemoRecords(updated)
      if (selectedRecord?.id === recId) {
        setSelectedRecord((prev) =>
          prev ? { ...prev, status: 'Rejected' as const, remarks: reason } : null
        )
      }
      setToastMessage('Record status updated to Rejected with remark.')
      return
    }

    if (!effectiveToken) {
      setToastMessage('Authentication token missing. Please sign in again.')
      return
    }

    try {
      await api(`/api/records/${recId}/reject`, effectiveToken, {
        method: 'POST',
        body: JSON.stringify({ reason: reason.trim() }),
      })
      await loadRealPlacementRecords(effectiveToken)
      setToastMessage('Record returned to Draft with rejection reason.')
    } catch (err) {
      setToastMessage(errorMessage(err))
    }
  }

  const handleDelete = async (recId: string) => {
    if (!effectiveIsRealUser) {
      if (!window.confirm('Are you sure you want to delete this record?')) return
      const updated = moduleRecords.filter((r) => r.id !== recId)
      if (!deletedDemoIdsRef.current.includes(recId)) {
        deletedDemoIdsRef.current = [...deletedDemoIdsRef.current, recId]
      }
      setModuleRecords(updated)
      persistDemoRecords(updated, deletedDemoIdsRef.current)
      if (selectedRecord?.id === recId) setSelectedRecord(null)
      setToastMessage('Record removed from module.')
      return
    }

    const reason = window.prompt(
      'Enter reason for deleting this draft record:',
      'Duplicate or incorrect entry'
    )
    if (reason === null) return
    if (!reason.trim()) {
      setToastMessage('A deletion reason is required.')
      return
    }

    if (!effectiveToken) {
      setToastMessage('Authentication token missing. Please sign in again.')
      return
    }

    try {
      await api(`/api/records/${recId}`, effectiveToken, {
        method: 'DELETE',
        body: JSON.stringify({ reason: reason.trim() }),
      })
      await loadRealPlacementRecords(effectiveToken)
      if (selectedRecord?.id === recId) setSelectedRecord(null)
      setToastMessage('Draft record deleted from backend.')
    } catch (err) {
      setToastMessage(errorMessage(err))
    }
  }

  const handleAddSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setFormError(null)
    const formData = new FormData(e.currentTarget)
    const newDetails: Record<string, unknown> = {}

    for (const col of record.columns) {
      const rawVal = formData.get(col.key)
      const val = typeof rawVal === 'string' ? rawVal.trim() : rawVal
      if (val !== null && val !== '') {
        if (col.type === 'boolean') {
          newDetails[col.key] = val === 'yes' || val === 'true'
        } else if (col.type === 'smallint' || col.type === 'integer') {
          const parsedInt = Number(val)
          if (!Number.isInteger(parsedInt) || parsedInt < 0) {
            setFormError(`${col.key.replace(/_/g, ' ')} must be a non-negative whole number.`)
            return
          }
          newDetails[col.key] = parsedInt
        } else if (col.type.startsWith('numeric')) {
          const parsedNum = Number(val)
          if (!Number.isFinite(parsedNum) || parsedNum < 0) {
            setFormError('Package (LPA) must be a valid non-negative number.')
            return
          }
          newDetails[col.key] = parsedNum
        } else {
          newDetails[col.key] = String(val)
        }
      }
    }

    const proofUrl = String(formData.get('proof_url') || '').trim()
    if (proofUrl) {
      try {
        const parsedUrl = new URL(proofUrl)
        if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
          setFormError('Proof link must use http:// or https://.')
          return
        }
      } catch {
        setFormError('Proof link must be a valid absolute URL (e.g. https://...).')
        return
      }
    }

    const evidenceInput = formData.get('evidence_file')
    const evidenceFile =
      evidenceInput instanceof File && evidenceInput.size > 0 ? evidenceInput : null
    const evidenceMimeType = evidenceFile ? resolveEvidenceMimeType(evidenceFile) : ''

    if (evidenceFile) {
      if (evidenceFile.size > MAX_EVIDENCE_BYTES) {
        setFormError('Evidence file must be 3 MB or smaller.')
        return
      }
      if (!ALLOWED_EVIDENCE_TYPES.has(evidenceMimeType)) {
        setFormError('Evidence file must be a PDF, PNG, JPEG, or plain-text file.')
        return
      }
    }

    const statusVal = (formData.get('status') as 'Submitted' | 'Draft') || 'Submitted'
    const remarksVal = String(formData.get('remarks') || '').trim()

    const deptId = Number(formData.get('department_id')) || selectedDepartmentId || getDefaultDepartmentId(directory)
    const matchedDept = directory.departments.find((d) => d.id === deptId)
    const matchedSchool = matchedDept
      ? directory.schools.find((s) => s.id === matchedDept.school_id)
      : undefined
    const progIdRaw = String(formData.get('programme_id') || '').trim()
    const progId = progIdRaw ? Number(progIdRaw) : null
    const matchedProg = progId ? directory.programmes.find((p) => p.id === progId) : undefined
    const matchedYear =
      directory.years.find((y) => normalizeAcademicYear(y.label) === activeAcademicYear) ||
      directory.years.find((y) => y.is_current) ||
      directory.years[0]

    console.info('[Placement] handleAddSubmit invoked', {
      effectiveIsRealUser,
      hasToken: Boolean(effectiveToken),
      statusVal,
      academicYearId: matchedYear?.id ?? null,
      schoolId: matchedDept?.school_id ?? null,
      departmentId: matchedDept?.id ?? null,
      programmeId: progId,
      hasEvidenceFile: Boolean(evidenceFile),
    })

    if (!effectiveIsRealUser) {
      const newRecord: RecordDetail = {
        id: `demo-plac-${Date.now().toString().slice(-6)}`,
        type_id: 2,
        type_name: record.name,
        academic_year_id: matchedYear?.id || 1,
        academic_year: matchedYear?.label || activeAcademicYear || 'AY 2025-26',
        school_id: matchedDept?.school_id || userStaff?.school_id || 1,
        school: matchedSchool?.name || 'School of Engineering',
        department_id: matchedDept?.id || userStaff?.department_id || 1,
        department: matchedDept?.name || 'Computer Engineering (COMP)',
        programme_id: matchedProg?.id ?? null,
        programme: matchedProg?.name,
        status: statusVal,
        actions: ['view', 'export'],
        proof: proofUrl || null,
        remarks: remarksVal,
        can_see_restricted: true,
        evidence: evidenceFile ? { filename: evidenceFile.name } : null,
        links: [],
        details: newDetails,
      }

      const updated = [newRecord, ...moduleRecords.filter((r) => r.id !== newRecord.id)]
      setModuleRecords(updated)
      persistDemoRecords(updated)
      setIsAddModalOpen(false)
      setToastMessage(`New demo record added to ${record.name}.`)
      return
    }

    if (!effectiveToken) {
      setFormError('Your session token is missing. Please sign in again.')
      return
    }

    if (!matchedYear?.id || !matchedDept?.id || !matchedDept.school_id) {
      setFormError('Academic year, school, or department could not be resolved from directory.')
      return
    }

    setIsSubmitting(true)
    try {
      console.info('[Placement] Calling POST /api/records', { type_id: 2 })
      const created = await api<RecordRow>('/api/records', effectiveToken, {
        method: 'POST',
        body: JSON.stringify({
          type_id: 2,
          academic_year_id: matchedYear.id,
          school_id: matchedDept.school_id,
          department_id: matchedDept.id,
          programme_id: progId,
          proof: proofUrl || null,
          remarks: remarksVal || null,
          details: newDetails,
        }),
      })
      console.info('[Placement] POST /api/records succeeded', { id: created.id })

      if (evidenceFile) {
        try {
          const contentBase64 = await fileToBase64(evidenceFile)
          console.info('[Placement] Calling PUT /api/records/{id}/evidence', { id: created.id })
          await api(`/api/records/${created.id}/evidence`, effectiveToken, {
            method: 'PUT',
            body: JSON.stringify({
              filename: evidenceFile.name,
              content_type: evidenceMimeType,
              content_base64: contentBase64,
            }),
          })
        } catch (uploadErr) {
          await loadRealPlacementRecords(effectiveToken)
          setFormError(
            `Record was saved as Draft, but evidence upload failed: ${errorMessage(uploadErr)}`
          )
          return
        }
      }

      if (statusVal === 'Submitted') {
        try {
          console.info('[Placement] Calling POST /api/records/{id}/submit', { id: created.id })
          await api(`/api/records/${created.id}/submit`, effectiveToken, { method: 'POST' })
        } catch (submitErr) {
          await loadRealPlacementRecords(effectiveToken)
          setFormError(
            `Record was saved as Draft, but submission failed: ${errorMessage(submitErr)}`
          )
          return
        }
      }

      await loadRealPlacementRecords(effectiveToken)
      setIsAddModalOpen(false)
      setToastMessage(
        statusVal === 'Submitted'
          ? 'Placement record created and submitted for verification.'
          : 'Placement draft saved to backend.'
      )
    } catch (err) {
      console.error('[Placement] Create record error:', err)
      setFormError(errorMessage(err))
    } finally {
      setIsSubmitting(false)
    }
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
      ...record.fields,
      'Proof Document',
      'Remarks',
    ]

    const rows = filteredRecords.map((r) => {
      const colValues = record.columns.map((col) => escapeCell(r.details?.[col.key]))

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
    link.setAttribute('download', `placements_records_${activeAcademicYear.replace(/[^a-zA-Z0-9]/g, '_')}.csv`)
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
            onClick={openAddModal}
            className="report-btn-primary flex items-center gap-1.5"
            title="Add a new placement record conforming to schema"
          >
            <Plus size={15} />
            <span>Add Record</span>
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="report-btn-outline flex items-center gap-1.5"
            title="Export CSV of filtered placement records"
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
            {loadError && (
              <div
                className="p-3 bg-red-50 border border-red-200 rounded-md text-xs font-medium text-red-800 flex items-center justify-between gap-2"
                role="alert"
              >
                <span className="flex items-center gap-1.5">
                  <AlertCircle size={14} />
                  <span>Failed to load placement records: {loadError}</span>
                </span>
                {effectiveIsRealUser && effectiveToken && (
                  <button
                    type="button"
                    onClick={() => void loadRealPlacementRecords(effectiveToken)}
                    className="underline font-bold"
                  >
                    Retry
                  </button>
                )}
              </div>
            )}

            {/* Control Bar: Search, Offer Date Range & Status Filters */}
            <div className="module-view-controls flex-wrap">
              <div className="module-search-wrapper">
                <Search className="module-search-icon" size={15} />
                <input
                  type="text"
                  placeholder="Search placements by student, admission no., company, job role..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="module-search-input"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-1.5 text-xs font-medium text-gray-600">
                  <Calendar size={13} className="text-gray-400" />
                  <span>Start Date</span>
                  <input
                    type="date"
                    aria-label="Start Date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="module-form-input py-1 px-2 text-xs w-auto"
                  />
                </label>

                <label className="flex items-center gap-1.5 text-xs font-medium text-gray-600">
                  <span>End Date</span>
                  <input
                    type="date"
                    aria-label="End Date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="module-form-input py-1 px-2 text-xs w-auto"
                  />
                </label>

                {(startDate || endDate) && (
                  <button
                    type="button"
                    onClick={() => {
                      setStartDate('')
                      setEndDate('')
                    }}
                    className="text-xs font-semibold text-red-800 hover:underline px-1.5 py-1"
                  >
                    Clear Dates
                  </button>
                )}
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

            {/* Placement Data Table */}
            <div className="module-data-table-card">
              <div className="overflow-x-auto">
                <table className="module-data-table">
                  <thead>
                    <tr>
                      <th style={{ width: '40px' }}>#</th>
                      {PLACEMENT_TABLE_COLUMNS.map((col) => (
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
                          {PLACEMENT_TABLE_COLUMNS.map((col) => {
                            const val = row.details?.[col.key]
                            const formatted =
                              col.key === 'package' && val !== undefined && val !== null && val !== ''
                                ? `${val}`
                                : formatDetailValue(val)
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
                            {row.evidence ? (
                              <button
                                type="button"
                                onClick={() => void handleDownloadEvidence(row)}
                                className="module-proof-link"
                                title={row.evidence.filename}
                              >
                                <FileText size={12} />
                                <span>{row.evidence.filename}</span>
                              </button>
                            ) : row.proof ? (
                              <a
                                href={row.proof}
                                target="_blank"
                                rel="noreferrer"
                                className="module-proof-link"
                                title={row.proof}
                              >
                                <FileText size={12} />
                                <span>Proof Link</span>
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
                                title="View More Placement & Company Details"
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
                      ))
                    ) : isLoadingRecords ? (
                      <tr>
                        <td colSpan={PLACEMENT_TABLE_COLUMNS.length + 5}>
                          <div className="module-empty-state">
                            <Clock className="module-empty-icon" size={28} />
                            <h3 className="font-semibold text-gray-700 mb-1">Loading placement records...</h3>
                            <p className="text-xs text-gray-500">Fetching records from backend.</p>
                          </div>
                        </td>
                      </tr>
                    ) : (
                      <tr>
                        <td colSpan={PLACEMENT_TABLE_COLUMNS.length + 5}>
                          <div className="module-empty-state">
                            <Table className="module-empty-icon" size={32} />
                            <h3 className="font-semibold text-gray-700 mb-1">No placement records found</h3>
                            <p className="text-xs text-gray-500 mb-3">
                              {searchTerm || statusFilter !== 'All' || startDate || endDate
                                ? `No placement records match your filters for ${activeAcademicYear}.`
                                : `No placement records entered yet for ${activeAcademicYear}.`}
                            </p>
                            <button
                              type="button"
                              onClick={openAddModal}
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

      {/* Modal: Add New Placement Record */}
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

            <form onSubmit={handleAddSubmit} noValidate className="flex flex-col flex-1 overflow-hidden">
              <div className="module-modal-body">
                {formError && (
                  <div className="mb-3 p-2.5 bg-red-50 border border-red-200 rounded text-xs font-medium text-red-800 flex items-center gap-1.5" role="alert">
                    <AlertCircle size={14} />
                    <span>{formError}</span>
                  </div>
                )}

                <div className="module-form-grid">
                  <div className="module-form-group">
                    <label className="module-form-label">Department</label>
                    <select
                      name="department_id"
                      className="module-form-select"
                      value={selectedDepartmentId || ''}
                      onChange={(e) => {
                        const nextDeptId = Number(e.target.value)
                        setSelectedDepartmentId(nextDeptId)
                        const nextProg = directory.programmes.find((p) => p.department_id === nextDeptId)
                        setSelectedProgrammeId(nextProg ? String(nextProg.id) : '')
                      }}
                    >
                      {directory.departments.map((dept) => (
                        <option key={dept.id} value={dept.id}>
                          {dept.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="module-form-group">
                    <label className="module-form-label">Programme</label>
                    <select
                      name="programme_id"
                      className="module-form-select"
                      value={selectedProgrammeId}
                      onChange={(e) => setSelectedProgrammeId(e.target.value)}
                    >
                      <option value="">None / Not Applicable</option>
                      {directory.programmes
                        .filter((prog) => prog.department_id === selectedDepartmentId)
                        .map((prog) => (
                          <option key={prog.id} value={prog.id}>
                            {prog.name}
                          </option>
                        ))}
                    </select>
                  </div>

                  {record.columns.map((col, idx) => {
                    const label = record.fields[idx] || col.key
                    const isNumeric = col.type.startsWith('numeric')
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

                        {col.type === 'boolean' ? (
                          <select name={col.key} defaultValue="" className="module-form-select">
                            <option value="">Select an option</option>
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
                            min={0}
                            step={1}
                            name={col.key}
                            placeholder="e.g. 2026"
                            className="module-form-input"
                          />
                        ) : isNumeric ? (
                          <input
                            type="number"
                            min={0}
                            step="0.01"
                            name={col.key}
                            placeholder="e.g. 12.50"
                            className="module-form-input"
                          />
                        ) : col.type === 'date' ? (
                          <input type="date" name={col.key} className="module-form-input" />
                        ) : (
                          <input
                            type="text"
                            name={col.key}
                            placeholder={`Enter ${label.toLowerCase()}`}
                            className="module-form-input"
                          />
                        )}
                      </div>
                    )
                  })}

                  <div className="module-form-group">
                    <label className="module-form-label">Evidence File (PDF, PNG, JPEG, TXT, max 3 MB)</label>
                    <input
                      type="file"
                      name="evidence_file"
                      accept="application/pdf,image/png,image/jpeg,text/plain"
                      className="module-form-input"
                    />
                  </div>

                  <div className="module-form-group">
                    <label className="module-form-label">External Proof URL (Optional)</label>
                    <input
                      type="url"
                      name="proof_url"
                      placeholder="https://..."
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
                  disabled={isSubmitting}
                  onClick={() => setIsAddModalOpen(false)}
                  className="report-btn-outline"
                >
                  Cancel
                </button>
                <button type="submit" disabled={isSubmitting} className="report-btn-primary">
                  {isSubmitting ? 'Saving...' : 'Save Record'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: View More Placement Details */}
      {selectedRecord && (
        <div className="module-modal-overlay" role="dialog" aria-modal="true">
          <div className="module-modal-box">
            <div className="module-modal-header">
              <div>
                <h3 className="module-modal-title">Placement Details · {formatDetailValue(selectedRecord.details?.student_name)}</h3>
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

              {/* Group 1: Company Details */}
              <div className="mb-4">
                <h4 className="text-xs font-bold uppercase tracking-wider text-gray-700 mb-2 flex items-center gap-1.5">
                  <Building2 size={13} className="text-red-800" />
                  <span>Company Details</span>
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {COMPANY_DETAIL_FIELDS.map((field) => (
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

              {/* Group 2: Placement Details */}
              <div className="mb-4">
                <h4 className="text-xs font-bold uppercase tracking-wider text-gray-700 mb-2 flex items-center gap-1.5">
                  <Briefcase size={13} className="text-red-800" />
                  <span>Placement Details</span>
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {PLACEMENT_DETAIL_FIELDS.map((field) => (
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

              {/* Group 3: Student & Offer Summary */}
              <div className="mb-4">
                <h4 className="text-xs font-bold uppercase tracking-wider text-gray-700 mb-2">
                  Student & Offer Summary
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {STUDENT_SUMMARY_FIELDS.map((field) => (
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
              <div className="p-3 bg-red-50/40 border border-red-100 rounded-md mb-3 space-y-2">
                <span className="text-xs font-bold text-gray-700 block">Attached Proof & Evidence</span>
                {selectedRecord.evidence && (
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-gray-600 flex items-center gap-1.5 font-medium">
                      <FileText size={14} className="text-red-800" />
                      {selectedRecord.evidence.filename}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleDownloadEvidence(selectedRecord)}
                      className="text-xs text-red-900 font-bold hover:underline flex items-center gap-1"
                    >
                      Download Evidence <ArrowDownToLine size={12} />
                    </button>
                  </div>
                )}
                {selectedRecord.proof && (
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-gray-600 truncate max-w-[70%]">{selectedRecord.proof}</span>
                    <a
                      href={selectedRecord.proof}
                      target="_blank"
                      rel="noreferrer"
                      className="text-xs text-red-900 font-bold hover:underline flex items-center gap-1"
                    >
                      Open Proof Link <ExternalLink size={12} />
                    </a>
                  </div>
                )}
                {!selectedRecord.evidence && !selectedRecord.proof && (
                  <span className="text-xs text-red-700 font-medium flex items-center gap-1">
                    <AlertCircle size={13} /> No proof or evidence attached to this record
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
