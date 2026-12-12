import {
  DEMO_STAFF,
  DEMO_DIRECTORY,
  DEMO_RECORDS,
  DEMO_REPORTS_SUMMARY,
} from './mock-demo-data'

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

export type RecordDetail = RecordRow & {
  details: Record<string, unknown>
  evidence: { filename: string } | null
  links: { id: string; type_id: number; relationship: string }[]
  can_see_restricted: boolean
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
  const headers = new Headers(options.headers)
  
  // Add Authorization header if token provided
  if (token) {
    headers.set('Authorization', `Bearer ${token}`)
  }
  
  // Add Content-Type for JSON payloads
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }
  
  // Add CSRF token for state-changing operations
  if (options.method && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(options.method)) {
    // Skip CSRF for login endpoint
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
