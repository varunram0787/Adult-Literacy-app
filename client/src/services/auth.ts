import { db } from '../db/db'
import { generateSalt, hashPasswordPBKDF2, verifyPasswordPBKDF2, bufToHex } from './crypto'
import type { User, CachedCredential } from '../types'

const OFFLINE_CREDENTIAL_PREFIX = 'cached_cred_'
const ACTIVE_SESSION_KEY = 'active_session'
const SESSION_EXPIRY_DAYS = 7

export interface AuthSession {
  user: User
  token?: string
  isOfflineSession: boolean
  expiresAt: number
}

/**
 * Cache volunteer's hashed credentials and user profile in Dexie meta
 * using Web Crypto PBKDF2 with salt.
 */
export async function cacheVolunteerCredential(
  username: string,
  password: string,
  user: User,
  token: string
): Promise<void> {
  const salt = generateSalt(16)
  const saltHex = bufToHex(salt)
  const hashHex = await hashPasswordPBKDF2(password, salt)
  const sessionExpiresAt = Date.now() + SESSION_EXPIRY_DAYS * 24 * 60 * 60 * 1000

  const cachedCred: CachedCredential = {
    username: username.toLowerCase().trim(),
    saltHex,
    hashHex,
    sessionExpiresAt,
    user,
    token
  }

  await db.meta.put({
    key: `${OFFLINE_CREDENTIAL_PREFIX}${cachedCred.username}`,
    value: cachedCred
  })
}

/**
 * Save active session to Dexie meta
 */
export async function saveActiveSession(session: AuthSession): Promise<void> {
  await db.meta.put({
    key: ACTIVE_SESSION_KEY,
    value: session
  })
}

/**
 * Get active session from Dexie meta if not expired
 */
export async function getActiveSession(): Promise<AuthSession | null> {
  const item = await db.meta.get(ACTIVE_SESSION_KEY)
  if (!item || !item.value) return null

  const session = item.value as AuthSession
  if (Date.now() > session.expiresAt) {
    await clearActiveSession()
    return null
  }
  return session
}

/**
 * Clear active session on logout
 */
export async function clearActiveSession(): Promise<void> {
  await db.meta.delete(ACTIVE_SESSION_KEY)
}

/**
 * Authenticate offline using cached PBKDF2 hash from Dexie
 */
export async function authenticateOffline(
  username: string,
  password: string
): Promise<{ success: boolean; session?: AuthSession; error?: string }> {
  const normalizedUser = username.toLowerCase().trim()
  const record = await db.meta.get(`${OFFLINE_CREDENTIAL_PREFIX}${normalizedUser}`)

  if (!record || !record.value) {
    return {
      success: false,
      error: 'auth.noOfflineCredentials' // i18n key: No offline credentials cached. Please log in once while connected.
    }
  }

  const cached = record.value as CachedCredential

  if (Date.now() > cached.sessionExpiresAt) {
    return {
      success: false,
      error: 'auth.sessionExpired' // i18n key: Offline cached session has expired (7 days). Please reconnect to refresh.
    }
  }

  const isValid = await verifyPasswordPBKDF2(password, cached.saltHex, cached.hashHex)
  if (!isValid) {
    return {
      success: false,
      error: 'auth.invalidCredentials'
    }
  }

  const session: AuthSession = {
    user: cached.user,
    token: cached.token,
    isOfflineSession: true,
    expiresAt: cached.sessionExpiresAt
  }

  await saveActiveSession(session)
  return { success: true, session }
}

/**
 * Perform login: tries online API first, falls back to offline credentials if offline
 */
export async function login(
  username: string,
  password: string
): Promise<{ success: boolean; session?: AuthSession; error?: string }> {
  const isOnline = navigator.onLine

  if (isOnline) {
    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password })
      })

      if (response.ok) {
        const data = await response.json()
        const user: User = data.user
        const token: string = data.access_token
        const expiresAt = Date.now() + SESSION_EXPIRY_DAYS * 24 * 60 * 60 * 1000

        // Securely cache hashed credential in IndexedDB for subsequent offline logins
        await cacheVolunteerCredential(username, password, user, token)

        const session: AuthSession = {
          user,
          token,
          isOfflineSession: false,
          expiresAt
        }
        await saveActiveSession(session)
        return { success: true, session }
      } else {
        const errData = await response.json().catch(() => ({}))
        // If server responded with 401/400, credentials were explicitly rejected
        if (response.status === 401 || response.status === 403) {
          return { success: false, error: errData.detail || 'auth.invalidCredentials' }
        }
      }
    } catch {
      // Network failure while trying online endpoint - fall through to offline login
    }
  }

  // Fallback to offline authentication
  return authenticateOffline(username, password)
}
