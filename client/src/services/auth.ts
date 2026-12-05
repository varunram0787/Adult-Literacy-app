import { db } from '../db/db'
import { generateSalt, hashPasswordPBKDF2, verifyPasswordPBKDF2, bufToHex } from './crypto'
import type { User, CachedCredential } from '../types'

const OFFLINE_CREDENTIAL_PREFIX = 'cached_cred_'
const ACTIVE_SESSION_KEY = 'active_session'
const LAST_USER_ID_KEY = 'last_user_id'
const SESSION_EXPIRY_DAYS = 7

export interface AuthSession {
  user: User
  token?: string
  isOfflineSession: boolean
  expiresAt: number
}

/**
 * Cache a user's hashed credentials and profile in Dexie meta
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
  const previousUser = await db.meta.get(LAST_USER_ID_KEY)
  if (previousUser?.value && previousUser.value !== session.user.id) {
    if (await db.outbox.count() > 0) {
      throw new Error('auth.pendingChangesBeforeAccountSwitch')
    }

    await db.transaction(
      'rw',
      [
        db.learners,
        db.batches,
        db.attendanceEvents,
        db.assessments,
        db.lessonAttempts,
        db.aiConsentEvents,
        db.aiResponseCache,
        db.outreachLogs,
        db.meta
      ],
      async () => {
        await Promise.all([
          db.learners.clear(),
          db.batches.clear(),
          db.attendanceEvents.clear(),
          db.assessments.clear(),
          db.lessonAttempts.clear(),
          db.aiConsentEvents.clear(),
          db.aiResponseCache.clear(),
          db.outreachLogs.clear(),
          db.meta.delete('lastServerCursor'),
          db.meta.delete('lastSyncTime'),
          db.meta.delete('syncError'),
          db.meta.where('key').startsWith('learner_home_').delete()
        ])
      }
    )
  }

  await db.meta.bulkPut([
    { key: LAST_USER_ID_KEY, value: session.user.id },
    { key: ACTIVE_SESSION_KEY, value: session }
  ])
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
  const previousUser = await db.meta.get(LAST_USER_ID_KEY)
  if (!previousUser?.value) {
    await db.meta.put({ key: LAST_USER_ID_KEY, value: session.user.id })
  }
  return session
}

/**
 * Clear active session on logout
 */
export async function clearActiveSession(): Promise<void> {
  const active = await db.meta.get(ACTIVE_SESSION_KEY)
  if (active?.value) {
    const session = active.value as AuthSession
    await db.meta.put({ key: LAST_USER_ID_KEY, value: session.user.id })
  }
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

  try {
    await saveActiveSession(session)
    return { success: true, session }
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error
        ? error.message
        : 'Unable to switch accounts safely'
    }
  }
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
        const session: AuthSession = {
          user,
          token,
          isOfflineSession: false,
          expiresAt
        }
        await cacheVolunteerCredential(username, password, user, token)
        try {
          await saveActiveSession(session)
        } catch (error) {
          return {
            success: false,
            error: error instanceof Error
              ? error.message
              : 'Unable to switch accounts safely'
          }
        }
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

export async function loginDemoLearner(): Promise<{ success: boolean; session?: AuthSession; error?: string }> {
  if (!navigator.onLine) {
    return { success: false, error: 'auth.demoLearnerNeedsInternet' }
  }
  try {
    const response = await fetch('/api/auth/demo-learner', { method: 'POST' })
    const data = await response.json().catch(() => ({}))
    if (!response.ok) {
      return { success: false, error: data.detail || 'auth.demoLearnerUnavailable' }
    }
    const session: AuthSession = {
      user: data.user as User,
      token: data.access_token as string,
      isOfflineSession: false,
      expiresAt: Date.now() + SESSION_EXPIRY_DAYS * 24 * 60 * 60 * 1000
    }
    await saveActiveSession(session)
    return { success: true, session }
  } catch {
    return { success: false, error: 'auth.demoLearnerUnavailable' }
  }
}
