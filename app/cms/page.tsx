'use client'

import { useState, useEffect } from 'react'
import { LoginView } from '@/components/login-view'
import CmsPanel from './cms-panel'

export default function CmsPage() {
  const [isAuthenticated, setIsAuthenticated] = useState(false)
  const [sessionToken, setSessionToken] = useState<string | null>(null)
  const [userProfile, setUserProfile] = useState<any>(null)
  const [isLoading, setIsLoading] = useState(true)

  useEffect(() => {
    // Check if user is already logged in
    const token = localStorage.getItem('cms_session_token')
    const profile = localStorage.getItem('cms_user_profile')
    
    if (token && profile) {
      const parsedProfile = JSON.parse(profile)
      setSessionToken(token)
      setUserProfile(parsedProfile)
      setIsAuthenticated(true)
    }
    setIsLoading(false)
  }, [])

  const handleLogin = (token: string, profile: any) => {
    // Verify user is Super Admin
    const isSuperAdmin = profile.roles?.includes('Super Admin') || 
                         profile.roles?.includes('IQAC Coordinator')
    
    if (!isSuperAdmin) {
      alert('🚫 Access Denied\n\nOnly Super Admins can access CMS Studio.\nPlease contact the system administrator.')
      return
    }

    // Store credentials
    localStorage.setItem('cms_session_token', token)
    localStorage.setItem('cms_user_profile', JSON.stringify(profile))
    setSessionToken(token)
    setUserProfile(profile)
    setIsAuthenticated(true)
  }

  const handleLogout = () => {
    localStorage.removeItem('cms_session_token')
    localStorage.removeItem('cms_user_profile')
    setIsAuthenticated(false)
    setSessionToken(null)
    setUserProfile(null)
  }

  if (isLoading) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-indigo-50 via-white to-purple-50 flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-indigo-600 mx-auto"></div>
          <p className="mt-4 text-gray-600">Loading...</p>
        </div>
      </div>
    )
  }

  if (!isAuthenticated) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-indigo-50 via-white to-purple-50 flex items-center justify-center p-4">
        <div className="max-w-md w-full">
          <div className="text-center mb-8">
            <div className="inline-flex items-center justify-center w-16 h-16 bg-indigo-600 rounded-2xl mb-4">
              <svg className="w-8 h-8 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
              </svg>
            </div>
            <h1 className="text-3xl font-bold text-gray-900 mb-2">
              CMS Studio
            </h1>
            <p className="text-gray-600">
              Super Admin Access Required
            </p>
            <p className="text-sm text-gray-500 mt-2">
              Secure administrative portal for managing accreditation data
            </p>
          </div>
          
          <div className="bg-white rounded-2xl shadow-xl p-8 border border-gray-100">
            <LoginView onSuccess={handleLogin} />
          </div>

          <div className="mt-6 text-center">
            <p className="text-xs text-gray-500">
              🔒 Protected by authentication • Only Super Admins can access
            </p>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div>
      <CmsPanel 
        sessionToken={sessionToken!} 
        userProfile={userProfile}
        onLogout={handleLogout}
      />
    </div>
  )
}

