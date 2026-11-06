import { db } from '../db/db'
import { mergeRecords } from './mergeLogic'
import { getActiveSession } from './auth'
import type {
  Learner,
  Batch,
  AttendanceEvent,
  Assessment,
  LessonAttempt,
  AIConsentEvent,
  OutreachLog,
  OutboxItem
} from '../types'

export type SyncState = 'synced' | 'pending' | 'syncing' | 'offline' | 'error'

export interface SyncResult {
  success: boolean
  pushed: number
  pulled: number
  error?: string
}

interface SyncAcknowledgement {
  itemId: string
  success: boolean
  error?: string
  retryable: boolean
}

interface SyncResponse {
  processedItemIds: string[]
  acknowledgements: SyncAcknowledgement[]
}

interface PullResponse {
  newCursor: number
  changes: {
    learners: Learner[]
    batches: Batch[]
    attendanceEvents: AttendanceEvent[]
    assessments: Assessment[]
    lessonAttempts: LessonAttempt[]
    aiConsentEvents: AIConsentEvent[]
    outreachLogs: OutreachLog[]
  }
}

const RETRY_BASE_MS = 1000
const RETRY_MAX_MS = 5 * 60 * 1000
const MAX_PUSH_BATCH_SIZE = 50

class SyncRequestError extends Error {
  readonly retryable: boolean

  constructor(message: string, retryable: boolean) {
    super(message)
    this.name = 'SyncRequestError'
    this.retryable = retryable
  }
}

class SyncManager {
  private activeSync: Promise<SyncResult> | null = null
  private retryTimer: ReturnType<typeof setTimeout> | null = null
  private listeners: Array<() => void> = []

  subscribe(listener: () => void): () => void {
    this.listeners.push(listener)
    return () => {
      this.listeners = this.listeners.filter(current => current !== listener)
    }
  }

  private notify() {
    this.listeners.forEach(listener => listener())
  }

  async getPendingCount(): Promise<number> {
    return db.outbox.count()
  }

  async getLastSyncTime(): Promise<string | null> {
    const item = await db.meta.get('lastSyncTime')
    return item?.value ?? null
  }

  async getSyncStatus(): Promise<{
    state: SyncState
    pendingCount: number
    lastSync: string | null
    error: string | null
  }> {
    const [pendingCount, lastSync, errorItem] = await Promise.all([
      this.getPendingCount(),
      this.getLastSyncTime(),
      db.meta.get('syncError')
    ])

    if (!navigator.onLine) {
      return { state: 'offline', pendingCount, lastSync, error: errorItem?.value ?? null }
    }
    if (this.activeSync) {
      return { state: 'syncing', pendingCount, lastSync, error: errorItem?.value ?? null }
    }
    if (errorItem?.value) {
      return { state: 'error', pendingCount, lastSync, error: errorItem.value }
    }
    if (pendingCount > 0) {
      return { state: 'pending', pendingCount, lastSync, error: null }
    }
    return { state: 'synced', pendingCount, lastSync, error: null }
  }

  async syncForActiveSession(): Promise<SyncResult> {
    if (!navigator.onLine) {
      return { success: false, pushed: 0, pulled: 0, error: 'Device is offline' }
    }
    const session = await getActiveSession()
    if (!session?.token) {
      return { success: false, pushed: 0, pulled: 0, error: 'No valid session token is available for synchronization' }
    }
    return this.syncNow()
  }

  syncNow(options: { force?: boolean } = {}): Promise<SyncResult> {
    if (this.activeSync) return this.activeSync

    const running = this.runSync(options.force === true).finally(() => {
      this.activeSync = null
      this.notify()
    })
    this.activeSync = running
    this.notify()
    return running
  }

  private async runSync(force: boolean): Promise<SyncResult> {
    let pushed = 0
    let pulled = 0

    if (!navigator.onLine) {
      return { success: false, pushed, pulled, error: 'Device is offline' }
    }

    try {
      const session = await getActiveSession()
      if (!session?.token) {
        throw new SyncRequestError('No valid session token is available for synchronization', false)
      }

      const deviceId = await db.getDeviceId()
      const headers = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.token}`
      }
      let pushHadFailures = false
      let pushError: string | undefined

      while (true) {
        const outboxItems = await db.outbox.orderBy('clientTimestamp').toArray()
        const retryableItems = outboxItems
          .filter(item => force || (!item.permanentError && this.isRetryDue(item)))
          .slice(0, MAX_PUSH_BATCH_SIZE)
        if (retryableItems.length === 0) break

        let pushResponse: Response
        try {
          pushResponse = await fetch('/api/sync/push', {
            method: 'POST',
            headers,
            body: JSON.stringify({
              deviceId,
              clientTimestamp: new Date().toISOString(),
              items: retryableItems
            })
          })
        } catch (error) {
          const message = this.errorMessage(error)
          await this.recordOutboxFailure(retryableItems, message, true)
          throw new SyncRequestError(message, true)
        }

        if (!pushResponse.ok) {
          const failure = this.httpError('Push', pushResponse.status)
          const retryable = this.isRetryableStatus(pushResponse.status)
          await this.recordOutboxFailure(retryableItems, failure, retryable)
          throw new SyncRequestError(failure, retryable)
        }

        const pushData = await this.readJson<SyncResponse>(pushResponse, 'Push')
        const acknowledgements = new Map(
          (pushData.acknowledgements || []).map(acknowledgement => [
            acknowledgement.itemId,
            acknowledgement
          ])
        )
        const confirmedIds = new Set(pushData.processedItemIds || [])

        for (const item of retryableItems) {
          const acknowledgement = acknowledgements.get(item.id)
          const succeeded = acknowledgement?.success === true && confirmedIds.has(item.id)
          if (succeeded) {
            await this.removeAcknowledgedItem(item)
            pushed++
            continue
          }

          pushHadFailures = true
          const error = acknowledgement?.error || 'Server did not confirm this operation'
          const retryable = !acknowledgement
            || acknowledgement.success
            || acknowledgement.retryable === true
          await this.recordOutboxFailure([item], error, retryable)
          pushError ||= error
        }

        if (!retryableItems.every(item => acknowledgements.has(item.id))) {
          pushError ||= 'Server omitted one or more operation acknowledgements'
        }

        if (pushHadFailures) break
      }

      const cursorItem = await db.meta.get('lastServerCursor')
      const sinceCursor = typeof cursorItem?.value === 'number' ? cursorItem.value : 0
      let pullResponse: Response
      try {
        pullResponse = await fetch(
          `/api/sync/pull?since=${sinceCursor}&deviceId=${encodeURIComponent(deviceId)}`,
          { method: 'GET', headers }
        )
      } catch (error) {
        const message = this.errorMessage(error)
        throw new SyncRequestError(message, true)
      }

      if (!pullResponse.ok) {
        throw new SyncRequestError(
          this.httpError('Pull', pullResponse.status),
          this.isRetryableStatus(pullResponse.status)
        )
      }

      const pullData = await this.readJson<PullResponse>(pullResponse, 'Pull')
      pulled = await this.applyPull(pullData)

      const remainingItems = await db.outbox.orderBy('clientTimestamp').toArray()
      if (pushHadFailures || remainingItems.length > 0) {
        const error = pushError
          || remainingItems.find(item => item.lastError)?.lastError
          || `${remainingItems.length} local changes are waiting to synchronize`
        await this.recordPendingFailure(error, remainingItems)
        return {
          success: false,
          pushed,
          pulled,
          error
        }
      }

      const now = new Date().toISOString()
      const completedWithoutPendingChanges = await db.transaction(
        'rw',
        db.outbox,
        db.meta,
        async () => {
          if (await db.outbox.count() > 0) return false
          await db.meta.put({ key: 'lastSyncTime', value: now })
          await db.meta.delete('syncError')
          await db.meta.delete('syncRetryCount')
          await db.meta.delete('syncRetryAt')
          return true
        }
      )
      if (!completedWithoutPendingChanges) {
        const pendingItems = await db.outbox.orderBy('clientTimestamp').toArray()
        const error = `${pendingItems.length} local changes are waiting to synchronize`
        await this.recordPendingFailure(error, pendingItems)
        return { success: false, pushed, pulled, error }
      }
      this.clearRetryTimer()
      this.notify()
      return { success: true, pushed, pulled }
    } catch (error) {
      const message = this.errorMessage(error)
      const retryable = error instanceof SyncRequestError ? error.retryable : true
      await this.recordCycleFailure(message, retryable)
      return { success: false, pushed, pulled, error: message }
    }
  }

  private isRetryDue(item: OutboxItem): boolean {
    if (!item.lastAttempt) return true
    const delay = this.retryDelay(item.retryCount)
    return Date.now() >= new Date(item.lastAttempt).getTime() + delay
  }

  private retryDelay(retryCount: number): number {
    return Math.min(RETRY_BASE_MS * (2 ** Math.max(0, retryCount - 1)), RETRY_MAX_MS)
  }

  private isRetryableStatus(status: number): boolean {
    return status === 408 || status === 425 || status === 429 || status >= 500
  }

  private httpError(operation: string, status: number): string {
    if (status === 401) return `${operation} rejected: session expired or invalid`
    if (status === 403) return `${operation} rejected: you are not authorized for this data`
    if (status === 422) return `${operation} rejected: request validation failed`
    return `${operation} failed with HTTP ${status}`
  }

  private errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : 'Synchronization failed unexpectedly'
  }

  private async readJson<T>(response: Response, operation: string): Promise<T> {
    try {
      return await response.json() as T
    } catch {
      throw new SyncRequestError(`${operation} returned an invalid response`, false)
    }
  }

  private async removeAcknowledgedItem(item: OutboxItem): Promise<void> {
    const table = this.entityTable(item.entityType)
    await db.transaction('rw', db.outbox, table, async () => {
      await db.outbox.delete(item.id)
      const remaining = await db.outbox
        .where('entityId')
        .equals(item.entityId)
        .filter(pending => pending.entityType === item.entityType)
        .count()
      if (remaining === 0) {
        await table.update(item.entityId, { syncStatus: 'synced' })
      }
    })
  }

  private async recordOutboxFailure(
    items: OutboxItem[],
    error: string,
    retryable: boolean
  ): Promise<void> {
    const now = new Date().toISOString()
    const updates = items.map(item => ({
      ...item,
      retryCount: retryable ? item.retryCount + 1 : item.retryCount,
      lastAttempt: now,
      lastError: error,
      permanentError: !retryable
    }))
    await db.outbox.bulkPut(updates)
    if (!retryable) await db.meta.put({ key: 'syncError', value: error })
  }

  private async recordCycleFailure(error: string, retryable: boolean): Promise<void> {
    await db.meta.put({ key: 'syncError', value: error })
    if (!retryable) {
      this.clearRetryTimer()
      this.notify()
      return
    }

    const retryCountItem = await db.meta.get('syncRetryCount')
    const retryCount = (typeof retryCountItem?.value === 'number' ? retryCountItem.value : 0) + 1
    const retryAt = Date.now() + this.retryDelay(retryCount)
    await db.meta.put({ key: 'syncRetryCount', value: retryCount })
    await db.meta.put({ key: 'syncRetryAt', value: retryAt })
    this.scheduleRetry(retryAt)
    this.notify()
  }

  private async recordPendingFailure(
    error: string,
    pendingItems: OutboxItem[]
  ): Promise<void> {
    await db.meta.put({ key: 'syncError', value: error })
    const retryTimes = pendingItems
      .filter(item => !item.permanentError)
      .map(item => item.lastAttempt
        ? new Date(item.lastAttempt).getTime() + this.retryDelay(item.retryCount)
        : Date.now())
    if (retryTimes.length > 0) {
      this.scheduleRetry(Math.min(...retryTimes))
    } else {
      this.clearRetryTimer()
    }
    this.notify()
  }

  private scheduleRetry(retryAt: number): void {
    this.clearRetryTimer()
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null
      if (navigator.onLine) void this.syncNow()
    }, Math.max(0, retryAt - Date.now()))
  }

  private clearRetryTimer(): void {
    if (this.retryTimer) clearTimeout(this.retryTimer)
    this.retryTimer = null
  }

  private entityTable(entityType: OutboxItem['entityType']) {
    switch (entityType) {
      case 'learner':
        return db.learners
      case 'batch':
        return db.batches
      case 'attendanceEvent':
        return db.attendanceEvents
      case 'assessment':
        return db.assessments
      case 'lessonAttempt':
        return db.lessonAttempts
      case 'aiConsent':
        return db.aiConsentEvents
      case 'outreachLog':
        return db.outreachLogs
    }
  }

  private async applyPull(pullData: PullResponse): Promise<number> {
    if (
      typeof pullData?.newCursor !== 'number'
      || !pullData.changes
      || !Array.isArray(pullData.changes.learners)
      || !Array.isArray(pullData.changes.batches)
      || !Array.isArray(pullData.changes.attendanceEvents)
      || !Array.isArray(pullData.changes.assessments)
      || !Array.isArray(pullData.changes.lessonAttempts)
      || !Array.isArray(pullData.changes.aiConsentEvents)
      || !Array.isArray(pullData.changes.outreachLogs)
    ) {
      throw new SyncRequestError('Pull response is missing required changes or cursor', false)
    }

    let pulled = 0
    await db.transaction('rw', [
      db.learners,
      db.batches,
      db.attendanceEvents,
      db.assessments,
      db.lessonAttempts,
      db.aiConsentEvents,
      db.outreachLogs,
      db.outbox,
      db.meta
    ],
      async () => {
        for (const incoming of pullData.changes.learners) {
          const existing = await db.learners.get(incoming.id)
          const merged = existing ? mergeRecords(existing, incoming) : incoming
          merged.syncStatus = await this.hasPendingOperations('learner', incoming.id)
            ? 'pending'
            : 'synced'
          await db.learners.put(merged)
          pulled++
        }

        for (const incoming of pullData.changes.batches) {
          const existing = await db.batches.get(incoming.id)
          const merged = existing ? mergeRecords(existing, incoming) : incoming
          merged.syncStatus = await this.hasPendingOperations('batch', incoming.id)
            ? 'pending'
            : 'synced'
          await db.batches.put(merged)
          pulled++
        }

        const appendIncoming = async <T extends { id: string; syncStatus: 'pending' | 'synced' }>(
          table: { get: (id: string) => Promise<T | undefined>; put: (record: T) => Promise<unknown> },
          entityType: OutboxItem['entityType'],
          records: T[]
        ) => {
          for (const incoming of records) {
            const existing = await table.get(incoming.id)
            if (!existing) {
              await table.put({ ...incoming, syncStatus: 'synced' })
            } else if (!(await this.hasPendingOperations(entityType, incoming.id))) {
              await table.put({ ...incoming, syncStatus: 'synced' })
            }
            pulled++
          }
        }

        await appendIncoming(db.attendanceEvents, 'attendanceEvent', pullData.changes.attendanceEvents)
        await appendIncoming(db.assessments, 'assessment', pullData.changes.assessments)
        await appendIncoming(db.lessonAttempts, 'lessonAttempt', pullData.changes.lessonAttempts)
        await appendIncoming(db.aiConsentEvents, 'aiConsent', pullData.changes.aiConsentEvents)
        await appendIncoming(db.outreachLogs, 'outreachLog', pullData.changes.outreachLogs)
        await db.meta.put({ key: 'lastServerCursor', value: pullData.newCursor })
      }
    )
    return pulled
  }

  private async hasPendingOperations(
    entityType: OutboxItem['entityType'],
    entityId: string
  ): Promise<boolean> {
    return db.outbox
      .where('entityId')
      .equals(entityId)
      .filter(item => item.entityType === entityType)
      .count()
      .then(count => count > 0)
  }
}

export const syncManager = new SyncManager()
