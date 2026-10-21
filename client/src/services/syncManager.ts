import { db } from '../db/db'
import { mergeRecords } from './mergeLogic'
import { getActiveSession } from './auth'
import type { Learner, Batch, AttendanceEvent, Assessment, OutreachLog, OutboxItem } from '../types'

export type SyncState = 'synced' | 'pending' | 'syncing' | 'offline'

class SyncManager {
  private isSyncing = false
  private listeners: Array<() => void> = []

  subscribe(listener: () => void): () => void {
    this.listeners.push(listener)
    return () => {
      this.listeners = this.listeners.filter(l => l !== listener)
    }
  }

  private notify() {
    this.listeners.forEach(l => l())
  }

  async getPendingCount(): Promise<number> {
    return await db.outbox.count()
  }

  async getLastSyncTime(): Promise<string | null> {
    const item = await db.meta.get('lastSyncTime')
    return item ? item.value : null
  }

  async getSyncStatus(): Promise<{ state: SyncState; pendingCount: number; lastSync: string | null }> {
    const pendingCount = await this.getPendingCount()
    const lastSync = await this.getLastSyncTime()

    if (!navigator.onLine) {
      return { state: 'offline', pendingCount, lastSync }
    }
    if (this.isSyncing) {
      return { state: 'syncing', pendingCount, lastSync }
    }
    if (pendingCount > 0) {
      return { state: 'pending', pendingCount, lastSync }
    }
    return { state: 'synced', pendingCount, lastSync }
  }

  /**
   * Main synchronization routine:
   * 1. Push pending outbox mutations to POST /api/sync/push
   * 2. Pull server updates from GET /api/sync/pull?since=<cursor>
   * 3. Apply field-level merge for learners & batches, and append-only for events
   */
  async syncNow(): Promise<{ success: boolean; pushed: number; pulled: number; error?: string }> {
    if (!navigator.onLine) {
      return { success: false, pushed: 0, pulled: 0, error: 'Device is offline' }
    }

    if (this.isSyncing) {
      return { success: false, pushed: 0, pulled: 0, error: 'Sync already in progress' }
    }

    this.isSyncing = true
    this.notify()

    try {
      const session = await getActiveSession()
      const token = session?.token
      const deviceId = await db.getDeviceId()

      const headers: Record<string, string> = {
        'Content-Type': 'application/json'
      }
      if (token) {
        headers['Authorization'] = `Bearer ${token}`
      }

      // Step 1: PUSH pending outbox items
      const outboxItems = await db.outbox.orderBy('clientTimestamp').limit(50).toArray()
      let pushedCount = 0

      if (outboxItems.length > 0) {
        const pushPayload = {
          deviceId,
          clientTimestamp: new Date().toISOString(),
          items: outboxItems
        }

        const pushRes = await fetch('/api/sync/push', {
          method: 'POST',
          headers,
          body: JSON.stringify(pushPayload)
        })

        if (!pushRes.ok) {
          throw new Error(`Push failed with status ${pushRes.status}`)
        }

        const pushData = await pushRes.json()
        const processedIds: string[] = pushData.processedItemIds || []

        // Remove processed items from outbox and mark local records synced
        for (const outboxItem of outboxItems) {
          if (processedIds.includes(outboxItem.id)) {
            await db.outbox.delete(outboxItem.id)
            pushedCount++

            // Mark local entity syncStatus
            await this.markEntitySynced(outboxItem.entityType, outboxItem.entityId)
          }
        }
      }

      // Step 2: PULL changes from server
      const cursorItem = await db.meta.get('lastServerCursor')
      const sinceCursor = cursorItem ? cursorItem.value : 0

      const pullRes = await fetch(`/api/sync/pull?since=${sinceCursor}&deviceId=${encodeURIComponent(deviceId)}`, {
        method: 'GET',
        headers
      })

      let pulledCount = 0

      if (pullRes.ok) {
        const pullData = await pullRes.json()
        const { newCursor, changes } = pullData

        if (changes) {
          // Merge Learners (field-level merge)
          if (changes.learners && Array.isArray(changes.learners)) {
            for (const incoming of changes.learners as Learner[]) {
              const existing = await db.learners.get(incoming.id)
              if (existing) {
                const merged = mergeRecords(existing, incoming)
                merged.syncStatus = 'synced'
                await db.learners.put(merged)
              } else {
                incoming.syncStatus = 'synced'
                await db.learners.put(incoming)
              }
              pulledCount++
            }
          }

          // Merge Batches (field-level merge)
          if (changes.batches && Array.isArray(changes.batches)) {
            for (const incoming of changes.batches as Batch[]) {
              const existing = await db.batches.get(incoming.id)
              if (existing) {
                const merged = mergeRecords(existing, incoming)
                merged.syncStatus = 'synced'
                await db.batches.put(merged)
              } else {
                incoming.syncStatus = 'synced'
                await db.batches.put(incoming)
              }
              pulledCount++
            }
          }

          // Attendance Events (append-only)
          if (changes.attendanceEvents && Array.isArray(changes.attendanceEvents)) {
            for (const incoming of changes.attendanceEvents as AttendanceEvent[]) {
              incoming.syncStatus = 'synced'
              await db.attendanceEvents.put(incoming)
              pulledCount++
            }
          }

          // Assessments (append-only)
          if (changes.assessments && Array.isArray(changes.assessments)) {
            for (const incoming of changes.assessments as Assessment[]) {
              incoming.syncStatus = 'synced'
              await db.assessments.put(incoming)
              pulledCount++
            }
          }

          // Outreach Logs (append-only)
          if (changes.outreachLogs && Array.isArray(changes.outreachLogs)) {
            for (const incoming of changes.outreachLogs as OutreachLog[]) {
              incoming.syncStatus = 'synced'
              await db.outreachLogs.put(incoming)
              pulledCount++
            }
          }
        }

        // Update server cursor
        if (newCursor !== undefined) {
          await db.meta.put({ key: 'lastServerCursor', value: newCursor })
        }
      }

      // Record successful sync time
      const nowIso = new Date().toISOString()
      await db.meta.put({ key: 'lastSyncTime', value: nowIso })

      this.isSyncing = false
      this.notify()
      return { success: true, pushed: pushedCount, pulled: pulledCount }
    } catch (err: any) {
      this.isSyncing = false
      this.notify()
      return { success: false, pushed: 0, pulled: 0, error: err.message || 'Sync failed' }
    }
  }

  private async markEntitySynced(entityType: OutboxItem['entityType'], id: string): Promise<void> {
    switch (entityType) {
      case 'learner':
        await db.learners.update(id, { syncStatus: 'synced' })
        break
      case 'batch':
        await db.batches.update(id, { syncStatus: 'synced' })
        break
      case 'attendanceEvent':
        await db.attendanceEvents.update(id, { syncStatus: 'synced' })
        break
      case 'assessment':
        await db.assessments.update(id, { syncStatus: 'synced' })
        break
      case 'outreachLog':
        await db.outreachLogs.update(id, { syncStatus: 'synced' })
        break
    }
  }
}

export const syncManager = new SyncManager()
