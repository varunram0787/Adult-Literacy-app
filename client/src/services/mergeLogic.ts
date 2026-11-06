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
  const merged: Record<string, any> = { ...localRecord }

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

    const localTime = localTimestamps[key] || localRecord.updatedAt
    const incomingTime = incomingTimestamps[key] || incomingRecord.updatedAt
    const localMs = Date.parse(localTime)
    const incomingMs = Date.parse(incomingTime)

    if (Number.isFinite(incomingMs) && (!Number.isFinite(localMs) || incomingMs > localMs)) {
      merged[key] = incomingVal
      mergedTimestamps[key] = incomingTime
    } else {
      merged[key] = localVal
      if (Number.isFinite(localMs)) mergedTimestamps[key] = localTime
    }
  }

  if (incomingRecord.deleted === true) {
    const incomingUpdateMs = Date.parse(incomingRecord.updatedAt)
    const localUpdateMs = Date.parse(localRecord.updatedAt)
    if (
      !localRecord.deleted
      && Number.isFinite(incomingUpdateMs)
      && (!Number.isFinite(localUpdateMs) || incomingUpdateMs > localUpdateMs)
    ) {
      merged.deleted = true
    }
  }

  const localUpdateMs = Date.parse(localRecord.updatedAt)
  const incomingUpdateMs = Date.parse(incomingRecord.updatedAt)
  if (Number.isFinite(incomingUpdateMs) && incomingUpdateMs > localUpdateMs) {
    merged.updatedAt = incomingRecord.updatedAt
  }
  merged.fieldTimestamps = mergedTimestamps

  return merged as T
}
