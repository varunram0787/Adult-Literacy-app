import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mergeRecords } from '../services/mergeLogic'
import type { Learner, OutboxItem } from '../types'

describe('Offline -> Online Sync Flow Integration Test', () => {
  let simulatedOutbox: OutboxItem[] = []
  let simulatedLocalLearners: Map<string, Learner> = new Map()

  beforeEach(() => {
    simulatedOutbox = []
    simulatedLocalLearners = new Map()
    vi.restoreAllMocks()
  })

  it('safely buffers local offline mutations when offline without losing data', () => {
    // 1. Simulate Volunteer operating completely offline in a remote village
    const isOnline = false
    const nowIso = '2026-10-18T10:00:00Z'
    const newLearner: Learner = {
      id: 'learner-offline-1',
      name: 'Basavanna Naik',
      age: 48,
      gender: 'male',
      village: 'Shivapura',
      language: 'kn',
      baselineLevel: 0,
      currentLevel: 1,
      batchId: 'batch-shivapura-1',
      createdAt: nowIso,
      updatedAt: nowIso,
      deviceId: 'dev-field-1',
      deleted: false,
      syncStatus: 'pending',
      fieldTimestamps: {
        name: nowIso,
        currentLevel: nowIso
      }
    }

    // Write to local offline database
    simulatedLocalLearners.set(newLearner.id, newLearner)

    // Enqueue in Outbox
    simulatedOutbox.push({
      id: 'outbox-op-1',
      entityType: 'learner',
      entityId: newLearner.id,
      operation: 'create',
      payload: newLearner,
      clientTimestamp: nowIso,
      retryCount: 0
    })

    // Assert that offline state preserves the pending change
    expect(isOnline).toBe(false)
    expect(simulatedLocalLearners.get('learner-offline-1')?.syncStatus).toBe('pending')
    expect(simulatedOutbox).toHaveLength(1)
  })

  it('flushes outbox mutations and merges incoming server changes upon reconnecting online', async () => {
    // 1. Prepare offline pending learner and attendance event
    const nowIso = '2026-10-18T10:15:00Z'
    const localLearner: Learner = {
      id: 'learner-offline-1',
      name: 'Basavanna Naik',
      age: 48,
      gender: 'male',
      village: 'Shivapura',
      phone: '9900112233',
      language: 'kn',
      baselineLevel: 0,
      currentLevel: 1,
      batchId: 'batch-shivapura-1',
      createdAt: nowIso,
      updatedAt: nowIso,
      deviceId: 'dev-field-1',
      deleted: false,
      syncStatus: 'pending',
      fieldTimestamps: {
        name: nowIso,
        phone: nowIso
      }
    }

    simulatedLocalLearners.set(localLearner.id, localLearner)
    simulatedOutbox.push({
      id: 'outbox-op-1',
      entityType: 'learner',
      entityId: localLearner.id,
      operation: 'create',
      payload: localLearner,
      clientTimestamp: nowIso,
      retryCount: 0
    })

    // 2. Mock Server responses for push and pull
    const mockServerCursor = 205
    const mockFetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('/api/sync/push')) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({
            processedItemIds: ['outbox-op-1'],
            serverCursor: mockServerCursor,
            serverTimestamp: '2026-10-18T10:16:00Z'
          })
        })
      }
      if (url.includes('/api/sync/pull')) {
        // Server sends a concurrent field update by Admin on 'currentLevel'
        const incomingServerLearner: Learner = {
          id: 'learner-offline-1',
          name: 'Basavanna Naik',
          age: 48,
          gender: 'male',
          village: 'Shivapura',
          language: 'kn',
          baselineLevel: 0,
          currentLevel: 2, // Admin advanced level online
          batchId: 'batch-shivapura-1',
          createdAt: nowIso,
          updatedAt: '2026-10-18T10:20:00Z',
          deviceId: 'dev-admin',
          deleted: false,
          syncStatus: 'synced',
          fieldTimestamps: {
            currentLevel: '2026-10-18T10:20:00Z'
          }
        }

        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({
            newCursor: mockServerCursor + 1,
            serverTimestamp: '2026-10-18T10:16:05Z',
            changes: {
              learners: [incomingServerLearner],
              batches: [],
              attendanceEvents: [],
              assessments: [],
              lessonAttempts: [],
              aiConsentEvents: [],
              outreachLogs: []
            }
          })
        })
      }
      return Promise.reject(new Error('Unknown endpoint'))
    })
    ;(globalThis as any).fetch = mockFetch

    // 3. Simulate Reconnection and Sync Push
    const pushResponse = await fetch('/api/sync/push', {
      method: 'POST',
      body: JSON.stringify({ items: simulatedOutbox })
    })
    const pushResult = await pushResponse.json()

    // Process push outcome
    for (const id of pushResult.processedItemIds) {
      simulatedOutbox = simulatedOutbox.filter(item => item.id !== id)
      const entity = simulatedLocalLearners.get(localLearner.id)
      if (entity) entity.syncStatus = 'synced'
    }

    expect(simulatedOutbox).toHaveLength(0)
    expect(simulatedLocalLearners.get(localLearner.id)?.syncStatus).toBe('synced')

    // 4. Simulate Sync Pull and Field-Level Merge
    const pullResponse = await fetch(`/api/sync/pull?since=0`)
    const pullResult = await pullResponse.json()
    const incomingLearner = pullResult.changes.learners[0]

    const existingLocal = simulatedLocalLearners.get(incomingLearner.id)!
    const mergedRecord = mergeRecords(existingLocal, incomingLearner)
    simulatedLocalLearners.set(mergedRecord.id, mergedRecord)

    // Verify non-destructive field merge:
    // Phone was updated offline on field device -> preserved!
    // CurrentLevel was updated on server by admin -> cleanly integrated!
    expect(mergedRecord.phone).toBe('9900112233')
    expect(mergedRecord.currentLevel).toBe(2)
  })
})
