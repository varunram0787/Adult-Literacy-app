/**
 * Field-level merge engine for Learners and Batches.
 * Each field carries its own updatedAt in `fieldTimestamps: Record<string, string>`.
 * The newest timestamp per field wins. Never overwrite a whole record.
 */

export interface MergeableEntity {
  id: string
  updatedAt: string
  fieldTimestamps?: Record<string, string>
  [key: string]: any
}

export function mergeRecords<T extends MergeableEntity>(localRecord: T, incomingRecord: T): T {
  const merged: any = { ...localRecord }

  const localTimestamps: Record<string, string> = localRecord.fieldTimestamps || {}
  const incomingTimestamps: Record<string, string> = incomingRecord.fieldTimestamps || {}
  const mergedTimestamps: Record<string, string> = { ...localTimestamps }

  // System keys that are not individual business fields
  const systemKeys = new Set(['id', 'createdAt', 'updatedAt', 'deviceId', 'syncStatus', 'fieldTimestamps', 'deleted'])

  // Collect all distinct keys from both records
  const allKeys = new Set([
    ...Object.keys(localRecord),
    ...Object.keys(incomingRecord)
  ])

  for (const key of allKeys) {
    if (systemKeys.has(key)) continue

    const localVal = localRecord[key]
    const incomingVal = incomingRecord[key]

    // If incoming doesn't define this field, keep local
    if (incomingVal === undefined) {
      merged[key] = localVal
      if (localTimestamps[key]) mergedTimestamps[key] = localTimestamps[key]
      continue
    }

    // If local doesn't define this field, take incoming
    if (localVal === undefined) {
      merged[key] = incomingVal
      if (incomingTimestamps[key]) mergedTimestamps[key] = incomingTimestamps[key]
      continue
    }

    // Both define the field: determine authoritative field timestamp
    const hasLocalExplicit = key in localTimestamps
    const hasIncomingExplicit = key in incomingTimestamps

    if (hasIncomingExplicit && !hasLocalExplicit) {
      // Incoming explicitly modified this field
      merged[key] = incomingVal
      mergedTimestamps[key] = incomingTimestamps[key]
    } else if (hasLocalExplicit && !hasIncomingExplicit) {
      // Local explicitly modified this field
      merged[key] = localVal
      mergedTimestamps[key] = localTimestamps[key]
    } else {
      // Either both are explicit or both are fallback
      const localTime = localTimestamps[key] || localRecord.updatedAt || '1970-01-01T00:00:00Z'
      const incomingTime = incomingTimestamps[key] || incomingRecord.updatedAt || '1970-01-01T00:00:00Z'

      const localMs = new Date(localTime).getTime()
      const incomingMs = new Date(incomingTime).getTime()

      if (incomingMs > localMs) {
        merged[key] = incomingVal
        mergedTimestamps[key] = incomingTime
      } else {
        merged[key] = localVal
        mergedTimestamps[key] = localTime
      }
    }
  }

  // Soft delete flag: if incoming is deleted and newer, respect it
  if (incomingRecord.deleted !== undefined) {
    const incomingUpdateMs = new Date(incomingRecord.updatedAt || 0).getTime()
    const localUpdateMs = new Date(localRecord.updatedAt || 0).getTime()
    if (incomingUpdateMs >= localUpdateMs) {
      merged.deleted = incomingRecord.deleted
    }
  }

  // Newest updatedAt overall
  const maxUpdateMs = Math.max(
    new Date(localRecord.updatedAt || 0).getTime(),
    new Date(incomingRecord.updatedAt || 0).getTime()
  )
  merged.updatedAt = new Date(maxUpdateMs).toISOString()
  merged.fieldTimestamps = mergedTimestamps

  return merged as T
}
