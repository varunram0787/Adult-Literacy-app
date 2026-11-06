import { describe, expect, it } from 'vitest'
import type { Assessment, AttendanceEvent, Batch, Learner } from '../types'
import { calculateAnalytics } from '../services/analytics'

const learner: Learner = {
  id: 'learner-a',
  name: 'Learner A',
  age: 30,
  gender: 'female',
  village: 'Village A',
  language: 'kn',
  baselineLevel: 0,
  currentLevel: 1,
  batchId: 'batch-a',
  createdAt: '2026-10-01T00:00:00Z',
  updatedAt: '2026-10-01T00:00:00Z',
  deviceId: 'device-a',
  deleted: false,
  syncStatus: 'synced',
  fieldTimestamps: {}
}

const batch: Batch = {
  id: 'batch-a',
  name: 'Morning Class',
  village: 'Village A',
  volunteerId: 'volunteer-a',
  scheduleDescription: '',
  createdAt: '2026-10-01T00:00:00Z',
  updatedAt: '2026-10-01T00:00:00Z',
  deviceId: 'device-a',
  deleted: false,
  syncStatus: 'synced',
  fieldTimestamps: {}
}

function attendance(
  id: string,
  status: AttendanceEvent['status'],
  timestamp: string,
  markedBy = 'Volunteer A',
  date = '2026-11-01'
): AttendanceEvent {
  return {
    id,
    learnerId: learner.id,
    batchId: batch.id,
    date,
    status,
    markedBy,
    timestamp,
    createdAt: timestamp,
    updatedAt: timestamp,
    deviceId: 'device-a',
    deleted: false,
    syncStatus: 'synced'
  }
}

describe('calculateAnalytics', () => {
  it('uses the latest event for rates and counts actual volunteer sessions', () => {
    const assessments: Assessment[] = [{
      id: 'assessment-a',
      learnerId: learner.id,
      batchId: batch.id,
      assessedBy: 'Volunteer A',
      date: '2026-11-01',
      letterScore: 4,
      wordScore: 3,
      sentenceScore: 2,
      writingScore: 1,
      numeracyScore: 5,
      totalScore: 15,
      computedLevel: 1,
      createdAt: '2026-11-01T12:00:00Z',
      updatedAt: '2026-11-01T12:00:00Z',
      deviceId: 'device-a',
      deleted: false,
      syncStatus: 'synced'
    }]

    const result = calculateAnalytics(
      [learner],
      [batch],
      [
        attendance('older', 'present', '2026-11-01T10:00:00Z', 'Old Mark'),
        attendance('latest', 'absent', '2026-11-01T10:05:00Z')
      ],
      assessments,
      '2026-11-01'
    )

    expect(result.overallAttendanceRate).toBe(0)
    expect(result.attendanceRecords).toBe(1)
    expect(result.atRiskCount).toBe(1)
    expect(result.batchAttendance[0].rate).toBe(0)
    expect(result.volunteerActivity).toEqual([{
      volunteer: 'Volunteer A',
      sessions: 1,
      assessments: 1
    }])
  })

  it('returns no attendance rate when the records contain no marks', () => {
    const result = calculateAnalytics([learner], [batch], [], [], '2026-11-01')
    expect(result.overallAttendanceRate).toBeNull()
    expect(result.batchAttendance[0].rate).toBeNull()
    expect(result.attendanceRecords).toBe(0)
    expect(result.atRiskCount).toBe(0)
    expect(result.volunteerActivity).toEqual([])
  })

  it('does not count sessions held before the learner enrolled', () => {
    const newlyEnrolled = {
      ...learner,
      createdAt: '2026-11-01T00:00:00Z'
    }
    const result = calculateAnalytics(
      [newlyEnrolled],
      [batch],
      [
        attendance('old-1', 'absent', '2026-10-28T10:00:00Z', 'Volunteer A', '2026-10-28'),
        attendance('old-2', 'absent', '2026-10-29T10:00:00Z', 'Volunteer A', '2026-10-29'),
        attendance('old-3', 'absent', '2026-10-30T10:00:00Z', 'Volunteer A', '2026-10-30')
      ],
      [],
      '2026-11-01'
    )
    expect(result.atRiskCount).toBe(0)
  })
})
