import Dexie, { type Table } from 'dexie'
import { v4 as uuidv4 } from 'uuid'
import type {
  Learner,
  Batch,
  AttendanceEvent,
  Assessment,
  LessonAttempt,
  AIConsentEvent,
  AIResponseCache,
  OutreachLog,
  OutboxItem,
  MetaItem
} from '../types'

export class LiteracyDatabase extends Dexie {
  learners!: Table<Learner, string>
  batches!: Table<Batch, string>
  attendanceEvents!: Table<AttendanceEvent, string>
  assessments!: Table<Assessment, string>
  lessonAttempts!: Table<LessonAttempt, string>
  aiConsentEvents!: Table<AIConsentEvent, string>
  aiResponseCache!: Table<AIResponseCache, string>
  outreachLogs!: Table<OutreachLog, string>
  outbox!: Table<OutboxItem, string>
  meta!: Table<MetaItem, string>

  constructor() {
    super('AdultLiteracyTrackerDB')

    this.version(1).stores({
      learners: 'id, batchId, village, currentLevel, deleted, syncStatus, updatedAt',
      batches: 'id, village, volunteerId, deleted, syncStatus, updatedAt',
      attendanceEvents: 'id, learnerId, batchId, date, [batchId+date], status, timestamp, syncStatus',
      assessments: 'id, learnerId, batchId, date, computedLevel, syncStatus',
      outreachLogs: 'id, learnerId, outcome, syncStatus',
      outbox: 'id, entityType, entityId, operation, clientTimestamp',
      meta: 'key'
    })

    this.version(2).stores({
      lessonAttempts: 'id, learnerId, batchId, lessonId, attemptedAt, passed, syncStatus'
    })

    this.version(3).stores({
      aiConsentEvents: 'id, learnerId, action, recordedAt, syncStatus',
      aiResponseCache: 'id, userId, learnerId, requestType, sourceId, cachedAt'
    })
  }

  /**
   * Helper: Get or initialize persistent client deviceId
   */
  async getDeviceId(): Promise<string> {
    const existing = await this.meta.get('deviceId')
    if (existing && existing.value) {
      return existing.value
    }
    const newId = 'dev-' + uuidv4()
    await this.meta.put({ key: 'deviceId', value: newId })
    return newId
  }

  /**
   * Transactional write that queues outbox mutation
   */
  async queueOutbox(
    entityType: OutboxItem['entityType'],
    entityId: string,
    operation: OutboxItem['operation'],
    payload: any
  ): Promise<void> {
    await this.outbox.add(this.createOutboxItem(entityType, entityId, operation, payload))
  }

  createOutboxItem(
    entityType: OutboxItem['entityType'],
    entityId: string,
    operation: OutboxItem['operation'],
    payload: any
  ): OutboxItem {
    return {
      id: uuidv4(),
      entityType,
      entityId,
      operation,
      payload,
      clientTimestamp: new Date().toISOString(),
      retryCount: 0
    }
  }

  async writeWithOutbox<T extends { id: string }>(
    table: Table<T, string>,
    entityType: OutboxItem['entityType'],
    operation: OutboxItem['operation'],
    record: T,
    mode: 'add' | 'put' = 'put'
  ): Promise<void> {
    const outboxItem = this.createOutboxItem(entityType, record.id, operation, record)
    await this.transaction('rw', table, this.outbox, async () => {
      if (mode === 'add') {
        await table.add(record)
      } else {
        await table.put(record)
      }
      await this.outbox.add(outboxItem)
    })
  }

  async writeManyWithOutbox<T extends { id: string }>(
    table: Table<T, string>,
    entityType: OutboxItem['entityType'],
    records: T[]
  ): Promise<void> {
    if (records.length === 0) return
    const outboxItems = records.map(record =>
      this.createOutboxItem(entityType, record.id, 'create', record)
    )
    await this.transaction('rw', table, this.outbox, async () => {
      await table.bulkAdd(records)
      await this.outbox.bulkAdd(outboxItems)
    })
  }
}

export const db = new LiteracyDatabase()
