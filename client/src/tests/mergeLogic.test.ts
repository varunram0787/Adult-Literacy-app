import { describe, it, expect } from 'vitest'
import { mergeRecords } from '../services/mergeLogic'
import type { Learner } from '../types'

describe('Field-Level Merge Engine', () => {
  it('merges non-conflicting fields updated on different devices', () => {
    // Base learner
    const baseLearner: Learner = {
      id: 'l-uuid-1',
      name: 'Ramesh Kumar',
      age: 42,
      gender: 'male',
      village: 'Rampur',
      phone: '9800000001',
      language: 'hi',
      baselineLevel: 0,
      currentLevel: 1,
      batchId: 'b-1',
      createdAt: '2026-10-01T10:00:00Z',
      updatedAt: '2026-10-01T10:00:00Z',
      deviceId: 'dev-1',
      deleted: false,
      syncStatus: 'synced',
      fieldTimestamps: {
        phone: '2026-10-01T10:00:00Z',
        currentLevel: '2026-10-01T10:00:00Z'
      }
    }

    // Device 1 updates phone at 10:10
    const device1Version: Learner = {
      ...baseLearner,
      phone: '9899999999',
      updatedAt: '2026-10-01T10:10:00Z',
      fieldTimestamps: {
        phone: '2026-10-01T10:10:00Z',
        currentLevel: '2026-10-01T10:00:00Z'
      }
    }

    // Device 2 updates currentLevel to 2 at 10:20 (offline from Device 1)
    const device2Version: Learner = {
      ...baseLearner,
      currentLevel: 2,
      updatedAt: '2026-10-01T10:20:00Z',
      fieldTimestamps: {
        phone: '2026-10-01T10:00:00Z',
        currentLevel: '2026-10-01T10:20:00Z'
      }
    }

    // Merging device1 and device2
    const merged = mergeRecords(device1Version, device2Version)

    // Expected: phone from device1, currentLevel from device2! Neither is overwritten!
    expect(merged.phone).toBe('9899999999')
    expect(merged.currentLevel).toBe(2)
    expect(merged.fieldTimestamps.phone).toBe('2026-10-01T10:10:00Z')
    expect(merged.fieldTimestamps.currentLevel).toBe('2026-10-01T10:20:00Z')
    expect(new Date(merged.updatedAt).getTime()).toBe(new Date('2026-10-01T10:20:00Z').getTime())
  })

  it('resolves conflicting edits on same field by picking newest timestamp', () => {
    const local = {
      id: 'l-1',
      name: 'Old Name',
      updatedAt: '2026-10-01T12:00:00Z',
      fieldTimestamps: { name: '2026-10-01T12:00:00Z' }
    }

    const incoming = {
      id: 'l-1',
      name: 'New Name',
      updatedAt: '2026-10-01T12:05:00Z',
      fieldTimestamps: { name: '2026-10-01T12:05:00Z' }
    }

    const merged = mergeRecords(local, incoming)
    expect(merged.name).toBe('New Name')
    expect(merged.fieldTimestamps.name).toBe('2026-10-01T12:05:00Z')
  })

  it('merges baselineLevel by its field timestamp and preserves newer soft deletion', () => {
    const local = {
      id: 'l-2',
      name: 'Local Name',
      baselineLevel: 1,
      updatedAt: '2026-10-01T12:10:00Z',
      deleted: false,
      fieldTimestamps: {
        name: '2026-10-01T12:10:00Z',
        baselineLevel: '2026-10-01T12:00:00Z'
      }
    }
    const incoming = {
      id: 'l-2',
      name: 'Stale Name',
      baselineLevel: 2,
      updatedAt: '2026-10-01T12:20:00Z',
      deleted: true,
      fieldTimestamps: {
        name: '2026-10-01T12:05:00Z',
        baselineLevel: '2026-10-01T12:20:00Z'
      }
    }

    const merged = mergeRecords(local, incoming)
    expect(merged.name).toBe('Local Name')
    expect(merged.baselineLevel).toBe(2)
    expect(merged.fieldTimestamps.baselineLevel).toBe('2026-10-01T12:20:00Z')
    expect(merged.deleted).toBe(true)

    const laterNonDeleteUpdate = mergeRecords(merged, {
      ...incoming,
      updatedAt: '2026-10-01T12:25:00Z',
      deleted: false
    })
    expect(laterNonDeleteUpdate.deleted).toBe(true)
  })
})
