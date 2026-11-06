import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

interface MemoryOutboxItem {
  id: string
  entityId: string
  entityType: string
  clientTimestamp: string
  retryCount: number
  [key: string]: unknown
}

interface MemoryTable {
  get: (key: string) => Promise<unknown>
  put: (record: Record<string, unknown>) => Promise<unknown>
  add: (record: Record<string, unknown>) => Promise<unknown>
  update: (key: string, changes: Record<string, unknown>) => Promise<number>
  delete: (key: string) => Promise<void>
  count: () => Promise<number>
  bulkPut: (records: MemoryOutboxItem[]) => Promise<void>
  orderBy: (key: string) => { toArray: () => Promise<MemoryOutboxItem[]> }
  where: (key: string) => {
    equals: (value: string) => {
      count: () => Promise<number>
      filter: (predicate: (item: MemoryOutboxItem) => boolean) => {
        count: () => Promise<number>
      }
    }
  }
}

const mocks = vi.hoisted(() => {
  const stores = {
    learners: new Map<string, Record<string, unknown>>(),
    batches: new Map<string, Record<string, unknown>>(),
    attendanceEvents: new Map<string, Record<string, unknown>>(),
    assessments: new Map<string, Record<string, unknown>>(),
    lessonAttempts: new Map<string, Record<string, unknown>>(),
    aiConsentEvents: new Map<string, Record<string, unknown>>(),
    outreachLogs: new Map<string, Record<string, unknown>>(),
    outbox: new Map<string, MemoryOutboxItem>(),
    meta: new Map<string, Record<string, unknown>>()
  }

  const makeTable = (
    store: Map<string, Record<string, unknown>> | Map<string, MemoryOutboxItem>,
    primaryKey: 'id' | 'key'
  ): MemoryTable => {
    const records = () => [...store.values()] as MemoryOutboxItem[]
    const table: MemoryTable = {
      get: async key => store.get(key),
      put: async record => {
        const key = String(record[primaryKey])
        store.set(key, record as MemoryOutboxItem)
        return key
      },
      add: async record => {
        const key = String(record[primaryKey])
        if (store.has(key)) throw new Error('Duplicate key')
        store.set(key, record as MemoryOutboxItem)
        return key
      },
      update: async (key, changes) => {
        const existing = store.get(key)
        if (!existing) return 0
        store.set(key, { ...existing, ...changes } as MemoryOutboxItem)
        return 1
      },
      delete: async key => {
        store.delete(key)
      },
      count: async () => store.size,
      bulkPut: async items => {
        items.forEach(item => store.set(item.id, item))
      },
      orderBy: () => ({
        toArray: async () => records().sort((a, b) =>
          a.clientTimestamp.localeCompare(b.clientTimestamp)
        )
      }),
      where: key => ({
        equals: value => ({
          count: async () => records().filter(item => item[key] === value).length,
          filter: predicate => ({
            count: async () => records()
              .filter(item => item[key] === value)
              .filter(predicate).length
          })
        })
      })
    }
    return table
  }

  const db = {
    learners: makeTable(stores.learners, 'id'),
    batches: makeTable(stores.batches, 'id'),
    attendanceEvents: makeTable(stores.attendanceEvents, 'id'),
    assessments: makeTable(stores.assessments, 'id'),
    lessonAttempts: makeTable(stores.lessonAttempts, 'id'),
    aiConsentEvents: makeTable(stores.aiConsentEvents, 'id'),
    outreachLogs: makeTable(stores.outreachLogs, 'id'),
    outbox: makeTable(stores.outbox, 'id'),
    meta: makeTable(stores.meta, 'key'),
    getDeviceId: async () => 'test-device',
    transaction: async (...args: Array<() => Promise<unknown> | unknown>) => {
      const callback = args[args.length - 1]
      return callback()
    }
  }
  const reset = () => Object.values(stores).forEach(store => store.clear())

  return {
    db,
    reset,
    session: { token: 'test-token', user: { id: 'test-user' } }
  }
})

vi.mock('../db/db', () => ({ db: mocks.db }))
vi.mock('../services/auth', () => ({
  getActiveSession: async () => mocks.session
}))

import { db } from '../db/db'
import { syncManager } from '../services/syncManager'

const response = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status })

const emptyPull = () => response({
  newCursor: 10,
  changes: {
    learners: [],
    batches: [],
    attendanceEvents: [],
    assessments: [],
    lessonAttempts: [],
    aiConsentEvents: [],
    outreachLogs: []
  }
})

const successfulPush = (itemId: string) => response({
  processedItemIds: [itemId],
  acknowledgements: [{ itemId, success: true, retryable: false }]
})

const addPendingItem = async (id = 'operation-1') => {
  await db.outbox.add({
    id,
    entityId: 'learner-1',
    entityType: 'learner',
    operation: 'create',
    payload: { id: 'learner-1' },
    clientTimestamp: new Date().toISOString(),
    retryCount: 0
  })
}

beforeEach(() => {
  mocks.reset()
  vi.stubGlobal('navigator', { onLine: true })
  vi.stubGlobal('fetch', vi.fn())
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('syncManager', () => {
  it('pulls initial server records into IndexedDB and records the cursor', async () => {
    const incoming = {
      id: 'server-learner',
      name: 'Server Learner',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
      deviceId: 'server',
      deleted: false,
      fieldTimestamps: {}
    }
    vi.mocked(fetch).mockResolvedValue(response({
      newCursor: 12,
      changes: {
        learners: [incoming],
        batches: [],
        attendanceEvents: [],
        assessments: [],
        lessonAttempts: [],
        aiConsentEvents: [],
        outreachLogs: []
      }
    }))

    const result = await syncManager.syncForActiveSession()

    expect(result.success).toBe(true)
    expect(await db.learners.get('server-learner')).toMatchObject({
      name: 'Server Learner',
      syncStatus: 'synced'
    })
    expect(await db.meta.get('lastServerCursor')).toMatchObject({ value: 12 })
    expect(await db.meta.get('lastSyncTime')).toBeDefined()
  })

  it('stores synchronized lesson attempts for offline progress review', async () => {
    const incoming = {
      id: 'attempt-from-server',
      learnerId: 'learner-1',
      batchId: 'batch-1',
      lessonId: 'level0-letters',
      submittedBy: 'Volunteer',
      attemptedAt: '2026-01-02T10:00:00Z',
      answers: { q1: 0, q2: 2, q3: 1 },
      score: 3,
      totalQuestions: 3,
      passed: true,
      createdAt: '2026-01-02T10:00:00Z',
      updatedAt: '2026-01-02T10:00:00Z',
      deviceId: 'server',
      deleted: false
    }
    await db.lessonAttempts.put({
      ...incoming,
      score: 0,
      passed: false,
      syncStatus: 'pending'
    })
    vi.mocked(fetch).mockResolvedValue(response({
      newCursor: 13,
      changes: {
        learners: [],
        batches: [],
        attendanceEvents: [],
        assessments: [],
        lessonAttempts: [incoming],
        aiConsentEvents: [],
        outreachLogs: []
      }
    }))

    const result = await syncManager.syncForActiveSession()

    expect(result.success).toBe(true)
    expect(await db.lessonAttempts.get(incoming.id)).toMatchObject({
      lessonId: incoming.lessonId,
      score: 3,
      passed: true,
      syncStatus: 'synced'
    })
  })

  it('stores synchronized consent events for offline consent status', async () => {
    const incoming = {
      id: 'consent-from-server',
      learnerId: 'learner-1',
      purpose: 'learner_ai_assistance' as const,
      action: 'granted' as const,
      consentVersion: 'v1' as const,
      recordedAt: '2026-01-03T10:00:00Z',
      consentedBy: 'volunteer-1',
      createdAt: '2026-01-03T10:00:00Z',
      updatedAt: '2026-01-03T10:00:00Z',
      deviceId: 'server',
      deleted: false
    }
    vi.mocked(fetch).mockResolvedValue(response({
      newCursor: 14,
      changes: {
        learners: [],
        batches: [],
        attendanceEvents: [],
        assessments: [],
        lessonAttempts: [],
        aiConsentEvents: [incoming],
        outreachLogs: []
      }
    }))

    const result = await syncManager.syncForActiveSession()

    expect(result.success).toBe(true)
    expect(await db.aiConsentEvents.get(incoming.id)).toMatchObject({
      action: 'granted',
      consentedBy: 'volunteer-1',
      syncStatus: 'synced'
    })
  })

  it('pushes queued AI consent events through the append-only outbox', async () => {
    const now = '2026-01-03T10:00:00Z'
    const event = {
      id: 'local-consent-event',
      learnerId: 'learner-1',
      purpose: 'learner_ai_assistance' as const,
      action: 'granted' as const,
      consentVersion: 'v1' as const,
      createdAt: now,
      updatedAt: now,
      deviceId: 'test-device',
      deleted: false,
      syncStatus: 'pending' as const
    }
    const operationId = 'local-consent-operation'
    await db.aiConsentEvents.put(event)
    await db.outbox.add({
      id: operationId,
      entityId: event.id,
      entityType: 'aiConsent',
      operation: 'create',
      payload: event,
      clientTimestamp: now,
      retryCount: 0
    })
    vi.mocked(fetch)
      .mockResolvedValueOnce(successfulPush(operationId))
      .mockResolvedValueOnce(emptyPull())

    const result = await syncManager.syncForActiveSession()

    expect(result.success).toBe(true)
    expect(await db.outbox.count()).toBe(0)
    expect(await db.aiConsentEvents.get(event.id)).toMatchObject({
      action: 'granted',
      syncStatus: 'synced'
    })
  })

  it('keeps the outbox and reports a failed push without updating lastSyncTime', async () => {
    await addPendingItem()
    vi.mocked(fetch).mockResolvedValue(response({ detail: 'Unavailable' }, 503))

    const result = await syncManager.syncNow()

    expect(result.success).toBe(false)
    expect(await db.outbox.count()).toBe(1)
    expect(await db.meta.get('lastSyncTime')).toBeUndefined()
    expect(await db.outbox.get('operation-1')).toMatchObject({ retryCount: 1 })
  })

  it('does not report success or advance lastSyncTime when pull fails', async () => {
    await addPendingItem()
    vi.mocked(fetch)
      .mockResolvedValueOnce(successfulPush('operation-1'))
      .mockResolvedValueOnce(response({ detail: 'Unavailable' }, 503))

    const result = await syncManager.syncNow()

    expect(result.success).toBe(false)
    expect(await db.outbox.count()).toBe(0)
    expect(await db.meta.get('lastSyncTime')).toBeUndefined()
    expect(await db.meta.get('syncError')).toBeDefined()
  })

  it('preserves local data when the connection drops during pull', async () => {
    await addPendingItem()
    vi.mocked(fetch)
      .mockResolvedValueOnce(successfulPush('operation-1'))
      .mockRejectedValueOnce(new TypeError('Network disconnected'))

    const result = await syncManager.syncNow()

    expect(result.success).toBe(false)
    expect(result.error).toContain('Network disconnected')
    expect(await db.meta.get('lastSyncTime')).toBeUndefined()
  })

  it('retries temporary push failures with exponential backoff', async () => {
    vi.useFakeTimers()
    await addPendingItem()
    vi.mocked(fetch)
      .mockResolvedValueOnce(response({}, 503))
      .mockResolvedValueOnce(successfulPush('operation-1'))
      .mockResolvedValueOnce(emptyPull())

    const first = await syncManager.syncNow()
    expect(first.success).toBe(false)
    expect(vi.mocked(fetch)).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(1000)

    expect(vi.mocked(fetch)).toHaveBeenCalledTimes(3)
    expect(await db.outbox.count()).toBe(0)
    expect(await db.meta.get('lastSyncTime')).toBeDefined()
  })

  it('does not automatically retry permanent validation or authorization failures', async () => {
    await addPendingItem()
    vi.mocked(fetch).mockResolvedValue(response({
      processedItemIds: [],
      acknowledgements: [{
        itemId: 'operation-1',
        success: false,
        retryable: false,
        error: 'Not authorized'
      }]
    }))

    const result = await syncManager.syncNow()

    expect(result.success).toBe(false)
    expect(await db.outbox.get('operation-1')).toMatchObject({
      permanentError: true,
      lastError: 'Not authorized'
    })
    expect(vi.mocked(fetch)).toHaveBeenCalledTimes(2)
  })

  it('allows a manual sync to retry a permanently rejected item', async () => {
    await addPendingItem()
    vi.mocked(fetch)
      .mockResolvedValueOnce(response({
        processedItemIds: [],
        acknowledgements: [{
          itemId: 'operation-1',
          success: false,
          retryable: false,
          error: 'Payload validation failed'
        }]
      }))
      .mockResolvedValueOnce(emptyPull())
      .mockResolvedValueOnce(successfulPush('operation-1'))
      .mockResolvedValueOnce(emptyPull())

    await syncManager.syncNow()
    const retried = await syncManager.syncNow({ force: true })

    expect(retried.success).toBe(true)
    expect(await db.outbox.count()).toBe(0)
    expect(vi.mocked(fetch)).toHaveBeenCalledTimes(4)
  })

  it('shares one in-flight synchronization between concurrent callers', async () => {
    let resolvePush: ((value: Response) => void) | undefined
    const pushResponse = new Promise<Response>(resolve => {
      resolvePush = resolve
    })
    await addPendingItem()
    vi.mocked(fetch)
      .mockReturnValueOnce(pushResponse)
      .mockResolvedValueOnce(emptyPull())

    const first = syncManager.syncNow()
    const second = syncManager.syncNow()
    expect(second).toBe(first)

    resolvePush?.(successfulPush('operation-1'))
    const [firstResult, secondResult] = await Promise.all([first, second])
    expect(firstResult.success).toBe(true)
    expect(secondResult.success).toBe(true)
    expect(vi.mocked(fetch)).toHaveBeenCalledTimes(2)
  })
})
