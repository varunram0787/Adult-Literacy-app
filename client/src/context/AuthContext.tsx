import React, { createContext, useContext, useEffect, useState } from 'react'
import type { User } from '../types'
import {
  type AuthSession,
  login as authLogin,
  getActiveSession,
  clearActiveSession
} from '../services/auth'

interface AuthContextType {
  user: User | null
  session: AuthSession | null
  loading: boolean
  isOnline: boolean
  login: (username: string, password: string) => Promise<{ success: boolean; error?: string }>
  logout: () => Promise<void>
}

const AuthContext = createContext<AuthContextType | undefined>(undefined)

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [session, setSession] = useState<AuthSession | null>(null)
  const [loading, setLoading] = useState(true)
  const [isOnline, setIsOnline] = useState(navigator.onLine)

  useEffect(() => {
    const handleOnline = () => setIsOnline(true)
    const handleOffline = () => setIsOnline(false)

    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)

    // Load active session on boot
    getActiveSession().then(storedSession => {
      setSession(storedSession)
      setLoading(false)
    })

    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
    }
  }, [])

  const login = async (username: string, password: string) => {
    const result = await authLogin(username, password)
    if (result.success && result.session) {
      setSession(result.session)
      return { success: true }
    }
    return { success: false, error: result.error || 'auth.invalidCredentials' }
  }

  const logout = async () => {
    await clearActiveSession()
    setSession(null)
  }

  return (
    <AuthContext.Provider
      value={{
        user: session?.user || null,
        session,
        loading,
        isOnline,
        login,
        logout
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export const useAuth = () => {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within an AuthProvider')
  return ctx
}
