import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthSession } from '../services/auth'

const { syncForActiveSession } = vi.hoisted(() => ({
  syncForActiveSession: vi.fn()
}))

vi.mock('../services/syncManager', () => ({
  syncManager: { syncForActiveSession }
}))

import { synchronizeWhenSessionAvailable } from '../services/syncLifecycle'

const session: AuthSession = {
  user: {
    id: 'volunteer-1',
    email: 'volunteer@example.org',
    fullName: 'Volunteer',
    role: 'volunteer'
  },
  token: 'valid-session-token',
  isOfflineSession: false,
  expiresAt: Date.now() + 60_000
}

describe('session synchronization lifecycle', () => {
  beforeEach(() => {
    syncForActiveSession.mockReset()
  })

  it('starts the initial pull after a successful online login', () => {
    synchronizeWhenSessionAvailable(session, true)
    expect(syncForActiveSession).toHaveBeenCalledOnce()
  })

  it('starts synchronization after restoring a valid online startup session', () => {
    synchronizeWhenSessionAvailable(session, true)
    expect(syncForActiveSession).toHaveBeenCalledOnce()
  })

  it('does not attempt synchronization without a session or while offline', () => {
    synchronizeWhenSessionAvailable(null, true)
    synchronizeWhenSessionAvailable(session, false)
    expect(syncForActiveSession).not.toHaveBeenCalled()
  })
})
