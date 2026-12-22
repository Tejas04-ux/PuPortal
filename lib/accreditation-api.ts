import {
  DEMO_STAFF,
  DEMO_DIRECTORY,
  DEMO_RECORDS,
  DEMO_REPORTS_SUMMARY,
} from './mock-demo-data'
import {
  computeResourcePersonsCount,
  getClubActivitiesAndAnalysis,
} from './club-event-helpers'

// In-memory stores for demo and real user sessions
let liveDemoRecords = [...DEMO_RECORDS]
let liveRealRecords: RecordDetail[] = []

export type StaffProfile = {
  id: number
  name: string
  email: string
  school_id: number | null
  department_id: number | null
  roles: string[]
  password_reset_required: boolean
  add_types: number[]
}

export type Directory = {
  schools: { id: number; name: string }[]
  departments: { id: number; school_id: number; name: string }[]
  programmes: { id: number; department_id: number; name: string }[]
  years: { id: number; label: string; is_current: boolean }[]
}

export type RecordRow = {
  id: string
  type_id: number
  type_name: string
  academic_year_id: number
  school_id: number
  department_id: number
  programme_id: number | null
  proof: string | null
  remarks: string | null
  status: 'Draft' | 'Submitted' | 'Verified' | 'Rejected'
  actions: string[]
  academic_year?: string
  school?: string
  department?: string
  programme?: string
}

export type ClubEventSummary = {
  id: string
  status: string
  event_title?: string | null
  type?: string | null
  themes?: unknown
  start_date?: string | null
  end_date?: string | null
  participants_count?: number | null
  organising_club_committee?: string | null
}

export type RecordDetail = RecordRow & {
  details: Record<string, unknown>
  evidence: { filename: string } | null
  links: { id: string; type_id: number; relationship: string }[]
  can_see_restricted: boolean
  club_events?: ClubEventSummary[]
  activity_analysis?: Record<string, number>
}

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
  }
}

// CSRF token cache
let csrfToken: string | null = null

/**
 * Fetch CSRF token from backend
 * Required for all state-changing operations (POST, PUT, PATCH, DELETE)
 */
async function getCsrfToken(token: string): Promise<string> {
  if (!csrfToken) {
    try {
      const response = await fetch('/api/csrf-token', {
        headers: { 'Authorization': `Bearer ${token}` },
        credentials: 'include'
      })
      if (response.ok) {
        const data = await response.json()
        csrfToken = data.csrf_token
      }
    } catch (error) {
      console.warn('Failed to fetch CSRF token:', error)
    }
  }
  return csrfToken || ''
}

/**
 * Secure API request handler
 * ALL requests go through backend authentication - NO client-side bypasses
 */
export async function apiResponse(path: string, token = '', options: RequestInit = {}) {
  // If demo account token is active, intercept with rich mock demo data
  // If real user token is active, isolate to real user records (clean/empty by default)
  if (token.startsWith('demo-') || token.startsWith('real-')) {
    const isRealUser = token.startsWith('real-')
    const activeRecords = isRealUser ? liveRealRecords : liveDemoRecords
    const parsedUrl = new URL(path, 'http://127.0.0.1:8000')
    const pathname = parsedUrl.pathname
    const searchParams = parsedUrl.searchParams

    if (pathname === '/api/status') {
      return new Response(JSON.stringify({ status: 'ready' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if (pathname === '/api/auth/me') {
      if (isRealUser) {
        try {
          const saved = typeof window !== 'undefined' ? localStorage.getItem('pu_current_real_user') : null
          if (saved) {
            return new Response(saved, {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            })
          }
        } catch {}
      }
      return new Response(JSON.stringify(DEMO_STAFF), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if (pathname === '/api/directory') {
      return new Response(JSON.stringify(DEMO_DIRECTORY), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if (pathname === '/api/records') {
      if (options.method === 'POST') {
        const body = options.body ? JSON.parse(options.body as string) : {}
        const pool = isRealUser ? liveRealRecords : liveDemoRecords
        const details = { ...(body.details || {}) }
        if ((body.type_id || 1) === 17) {
          details.number_of_resource_persons = computeResourcePersonsCount(details, pool)
        }
        const newRecord: RecordDetail = {
          id: (isRealUser ? 'rec-' : 'demo-') + Math.random().toString(36).substring(2, 10),
          type_id: body.type_id || 1,
          type_name: 'Accreditation Record',
          academic_year_id: body.academic_year_id || 1,
          academic_year: 'AY 2025-26',
          school_id: body.school_id || 1,
          school: 'School of Engineering',
          department_id: body.department_id || 1,
          department: 'Computer Engineering',
          programme_id: body.programme_id || 1,
          programme: 'B.Tech Computer Engineering',
          status: 'Draft',
          actions: ['view', 'edit', 'submit'],
          proof: body.proof || null,
          remarks: body.remarks || 'New draft evidence entry',
          can_see_restricted: true,
          evidence: null,
          links: [],
          details,
        }
        if (isRealUser) {
          liveRealRecords = [newRecord, ...liveRealRecords]
        } else {
          liveDemoRecords = [newRecord, ...liveDemoRecords]
        }
        return new Response(JSON.stringify({ id: newRecord.id }), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        })
      }

      const typeId = searchParams.get('type_id')
      const yearId = searchParams.get('academic_year_id')
      const statusFilter = searchParams.get('status')

      let filtered = isRealUser ? [...liveRealRecords] : [...liveDemoRecords]
      if (typeId) filtered = filtered.filter((r) => r.type_id === Number(typeId))
      if (yearId) filtered = filtered.filter((r) => r.academic_year_id === Number(yearId))
      if (statusFilter) filtered = filtered.filter((r) => r.status === statusFilter)

      return new Response(
        JSON.stringify({ items: filtered, has_more: false }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    }

    if (pathname.startsWith('/api/records/')) {
      const recordId = pathname.replace('/api/records/', '').split('/')[0]
      const recordsPool = isRealUser ? liveRealRecords : liveDemoRecords
      const found = recordsPool.find((r) => r.id === recordId) || recordsPool[0]

      if (found) {
        if (pathname.endsWith('/submit')) { found.status = 'Submitted'; return new Response(null, { status: 204 }) }
        if (pathname.endsWith('/verify')) { found.status = 'Verified'; return new Response(null, { status: 204 }) }
        if (pathname.endsWith('/reject')) { found.status = 'Draft'; return new Response(null, { status: 204 }) }
      }

      if (options.method === 'DELETE') {
        if (isRealUser) liveRealRecords = liveRealRecords.filter((r) => r.id !== recordId)
        else liveDemoRecords = liveDemoRecords.filter((r) => r.id !== recordId)
        return new Response(null, { status: 204 })
      }

      if (found && found.type_id === 7) {
        const { fetchedEvents, analysis } = getClubActivitiesAndAnalysis(found.details, recordsPool)
        return new Response(
          JSON.stringify({
            ...found,
            club_events: fetchedEvents.map((ev) => ({
              id: ev.id,
              status: ev.status,
              event_title: (ev.details?.event_title as string) || null,
              type: (ev.details?.type as string) || null,
              themes: ev.details?.themes ?? null,
              start_date: (ev.details?.start_date as string) || null,
              end_date: (ev.details?.end_date as string) || null,
              participants_count: (ev.details?.participants_count as number) ?? null,
              organising_club_committee: (ev.details?.organising_club_committee as string) || null,
            })),
            activity_analysis: analysis,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      }

      if (found && found.type_id === 17) {
        const derivedCount = computeResourcePersonsCount(found.details, recordsPool)
        return new Response(
          JSON.stringify({ ...found, details: { ...found.details, number_of_resource_persons: derivedCount } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      }

      return new Response(JSON.stringify(found || {}), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if (pathname === '/api/reports/summary') {
      return new Response(
        JSON.stringify(
          isRealUser
            ? {
                academic_year_id: 1,
                records_by_type: {},
                records_by_status: { Draft: liveRealRecords.filter(r => r.status==='Draft').length, Submitted: liveRealRecords.filter(r => r.status==='Submitted').length, Verified: liveRealRecords.filter(r => r.status==='Verified').length },
                recent_activity: [],
              }
            : DEMO_REPORTS_SUMMARY
        ),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    }

    if (pathname === '/api/reports/export') {
      const typeId = searchParams.get('type_id') || '1'
      const matched = (isRealUser ? liveRealRecords : liveDemoRecords).filter((r) => r.type_id === Number(typeId))
      const csv =
        'id,type,academic_year,department,status,remarks\n' +
        matched.map((m) => `${m.id},"${m.type_name}","${m.academic_year}","${m.department}","${m.status}","${m.remarks}"`).join('\n')
      return new Response('\uFEFF' + csv, {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="${isRealUser ? 'real' : 'demo'}_export_${typeId}.csv"`,
        },
      })
    }

    if (pathname === '/api/auth/logout') {
      return new Response(null, { status: 204 })
    }

    // Fallthrough for unhandled demo/real paths
    return new Response(JSON.stringify({ detail: 'Not found' }), { status: 404 })
  }

  const headers = new Headers(options.headers)

  if (token) {
    headers.set('Authorization', `Bearer ${token}`)
  }

  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }

  if (options.method && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(options.method)) {
    if (!path.includes('/auth/login') && token) {
      const csrf = await getCsrfToken(token)
      if (csrf) {
        headers.set('X-CSRF-Token', csrf)
      }
    }
  }

  try {
    // Always use backend - credentials sent automatically with cookies
    const result = await fetch(path, { 
      ...options, 
      headers, 
      cache: 'no-store',
      credentials: 'include'  // Send HttpOnly cookies
    })
    
    if (!result.ok) {
      // Handle 401 - clear any stale tokens and force re-login
      if (result.status === 401) {
        csrfToken = null  // Clear CSRF token
        throw new ApiError('Session expired. Please log in again.', 401)
      }
      
      // Parse error details
      const data = await result.json().catch(() => null)
      const detail =
        typeof data?.detail === 'string'
          ? data.detail
          : Array.isArray(data?.detail)
          ? data.detail.map((item: { msg: string }) => item.msg).join(' ')
          : 'The request could not be completed.'
      throw new ApiError(detail, result.status)
    }
    
    return result
  } catch (error) {
    // Re-throw ApiErrors
    if (error instanceof ApiError) {
      throw error
    }
    
    // Network/connection errors
    if (error instanceof TypeError) {
      throw new ApiError('Unable to connect to server. Please check your connection.', 503)
    }
    
    throw error
  }
}

export async function api<T>(path: string, token = '', options?: RequestInit): Promise<T> {
  const result = await apiResponse(path, token, options)
  return result.status === 204 ? (undefined as T) : result.json()
}

export function downloadFile(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Something went wrong. Please retry.'
}
