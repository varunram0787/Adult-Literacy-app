import React, { createContext, useContext, useEffect, useState } from 'react'
import type { User } from '../types'
import {
  type AuthSession,
  login as authLogin,
  loginDemoLearner as authLoginDemoLearner,
  getActiveSession,
  clearActiveSession
} from '../services/auth'
import { synchronizeWhenSessionAvailable } from '../services/syncLifecycle'
import { syncManager } from '../services/syncManager'
import { db } from '../db/db'

interface AuthContextType {
  user: User | null
  session: AuthSession | null
  loading: boolean
  isOnline: boolean
  login: (username: string, password: string) => Promise<{ success: boolean; error?: string }>
  loginDemoLearner: () => Promise<{ success: boolean; error?: string }>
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
    const initializeSession = async () => {
      if ('caches' in window) {
        try {
          await window.caches.delete('api-cache')
        } catch (error) {
          console.error('Unable to remove the previous authenticated API cache', error)
        }
      }
      const storedSession = await getActiveSession()
      setSession(storedSession)
      setLoading(false)
      synchronizeWhenSessionAvailable(storedSession)
    }
    void initializeSession()

    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
    }
  }, [])

  const login = async (username: string, password: string) => {
    const result = await authLogin(username, password)
    if (result.success && result.session) {
      setSession(result.session)
      synchronizeWhenSessionAvailable(result.session)
      return { success: true }
    }
    return { success: false, error: result.error || 'auth.invalidCredentials' }
  }

  const loginDemoLearner = async () => {
    const result = await authLoginDemoLearner()
    if (result.success && result.session) {
      setSession(result.session)
      return { success: true }
    }
    return { success: false, error: result.error || 'auth.demoLearnerUnavailable' }
  }

  const logout = async () => {
    if ((await syncManager.getSyncStatus()).state === 'syncing') {
      throw new Error('auth.waitForSyncBeforeLogout')
    }
    if (await db.outbox.count() > 0) {
      throw new Error('auth.syncBeforeLogout')
    }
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
        loginDemoLearner,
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
