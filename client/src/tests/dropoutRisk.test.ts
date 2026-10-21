import { describe, it, expect } from 'vitest'
import { evaluateDropoutRisk } from '../services/dropoutRisk'
import type { AttendanceEvent, Learner } from '../types'

describe('evaluateDropoutRisk pure function', () => {
  const dummyLearner: Learner = {
    id: 'l-1',
    name: 'Suma Devi',
    age: 36,
    gender: 'female',
    village: 'Shivapura',
    language: 'kn',
    baselineLevel: 0,
    currentLevel: 1,
    batchId: 'b-1',
    createdAt: '2026-10-01T00:00:00Z',
    updatedAt: '2026-10-01T00:00:00Z',
    deviceId: 'dev-1',
    deleted: false,
    syncStatus: 'synced',
    fieldTimestamps: {}
  }

  it('returns not at risk when attendance is steady', () => {
    const dates = ['2026-10-10', '2026-10-12', '2026-10-14', '2026-10-16', '2026-10-18']
    const events: AttendanceEvent[] = dates.map(d => ({
      id: 'att-' + d,
      learnerId: 'l-1',
      batchId: 'b-1',
      date: d,
      status: 'present',
      markedBy: 'Volunteer',
      timestamp: `${d}T10:00:00Z`,
      createdAt: `${d}T10:00:00Z`,
      updatedAt: `${d}T10:00:00Z`,
      deviceId: 'dev-1',
      deleted: false,
      syncStatus: 'synced'
    }))

    const result = evaluateDropoutRisk(dummyLearner, events, dates, { referenceDate: '2026-10-18' })
    expect(result.isAtRisk).toBe(false)
    expect(result.riskLevel).toBe('none')
    expect(result.reasons).toHaveLength(0)
    expect(result.metrics.consecutiveAbsences).toBe(0)
    expect(result.metrics.last14DaysRate).toBe(100)
  })

  it('flags At Risk when absent 3+ consecutive sessions', () => {
    const dates = ['2026-10-10', '2026-10-12', '2026-10-14', '2026-10-16']
    const events: AttendanceEvent[] = [
      {
        id: 'att-1',
        learnerId: 'l-1',
        batchId: 'b-1',
        date: '2026-10-10',
        status: 'present',
        markedBy: 'Volunteer',
        timestamp: '2026-10-10T10:00:00Z',
        createdAt: '2026-10-10T10:00:00Z',
        updatedAt: '2026-10-10T10:00:00Z',
        deviceId: 'dev-1',
        deleted: false,
        syncStatus: 'synced'
      },
      {
        id: 'att-2',
        learnerId: 'l-1',
        batchId: 'b-1',
        date: '2026-10-12',
        status: 'absent',
        markedBy: 'Volunteer',
        timestamp: '2026-10-12T10:00:00Z',
        createdAt: '2026-10-12T10:00:00Z',
        updatedAt: '2026-10-12T10:00:00Z',
        deviceId: 'dev-1',
        deleted: false,
        syncStatus: 'synced'
      },
      {
        id: 'att-3',
        learnerId: 'l-1',
        batchId: 'b-1',
        date: '2026-10-14',
        status: 'absent',
        markedBy: 'Volunteer',
        timestamp: '2026-10-14T10:00:00Z',
        createdAt: '2026-10-14T10:00:00Z',
        updatedAt: '2026-10-14T10:00:00Z',
        deviceId: 'dev-1',
        deleted: false,
        syncStatus: 'synced'
      },
      {
        id: 'att-4',
        learnerId: 'l-1',
        batchId: 'b-1',
        date: '2026-10-16',
        status: 'absent',
        markedBy: 'Volunteer',
        timestamp: '2026-10-16T10:00:00Z',
        createdAt: '2026-10-16T10:00:00Z',
        updatedAt: '2026-10-16T10:00:00Z',
        deviceId: 'dev-1',
        deleted: false,
        syncStatus: 'synced'
      }
    ]

    const result = evaluateDropoutRisk(dummyLearner, events, dates, { referenceDate: '2026-10-16' })
    expect(result.isAtRisk).toBe(true)
    expect(result.reasons).toContain('dropout.reasonConsecutive')
    expect(result.metrics.consecutiveAbsences).toBe(3)
  })

  it('correctly handles append-only events where a later event corrects an absence', () => {
    const dates = ['2026-10-14', '2026-10-16']
    // Initially marked absent on 10-16, then 5 minutes later corrected to present
    const events: AttendanceEvent[] = [
      {
        id: 'att-1',
        learnerId: 'l-1',
        batchId: 'b-1',
        date: '2026-10-14',
        status: 'absent',
        markedBy: 'Volunteer',
        timestamp: '2026-10-14T10:00:00Z',
        createdAt: '2026-10-14T10:00:00Z',
        updatedAt: '2026-10-14T10:00:00Z',
        deviceId: 'dev-1',
        deleted: false,
        syncStatus: 'synced'
      },
      {
        id: 'att-2-old',
        learnerId: 'l-1',
        batchId: 'b-1',
        date: '2026-10-16',
        status: 'absent',
        markedBy: 'Volunteer',
        timestamp: '2026-10-16T10:00:00Z',
        createdAt: '2026-10-16T10:00:00Z',
        updatedAt: '2026-10-16T10:00:00Z',
        deviceId: 'dev-1',
        deleted: false,
        syncStatus: 'synced'
      },
      {
        id: 'att-2-new',
        learnerId: 'l-1',
        batchId: 'b-1',
        date: '2026-10-16',
        status: 'present',
        markedBy: 'Volunteer',
        timestamp: '2026-10-16T10:05:00Z',
        createdAt: '2026-10-16T10:05:00Z',
        updatedAt: '2026-10-16T10:05:00Z',
        deviceId: 'dev-1',
        deleted: false,
        syncStatus: 'synced'
      }
    ]

    const result = evaluateDropoutRisk(dummyLearner, events, dates, { referenceDate: '2026-10-16' })
    expect(result.metrics.consecutiveAbsences).toBe(0)
  })
})
