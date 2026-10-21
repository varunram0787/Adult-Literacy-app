import Dexie, { type Table } from 'dexie'
import { v4 as uuidv4 } from 'uuid'
import type {
  Learner,
  Batch,
  AttendanceEvent,
  Assessment,
  OutreachLog,
  OutboxItem,
  MetaItem
} from '../types'

export class LiteracyDatabase extends Dexie {
  learners!: Table<Learner, string>
  batches!: Table<Batch, string>
  attendanceEvents!: Table<AttendanceEvent, string>
  assessments!: Table<Assessment, string>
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
    const outboxItem: OutboxItem = {
      id: uuidv4(),
      entityType,
      entityId,
      operation,
      payload,
      clientTimestamp: new Date().toISOString(),
      retryCount: 0
    }
    await this.outbox.add(outboxItem)
  }
}

export const db = new LiteracyDatabase()
