import type { AIResponseCache } from '../types'

export function getCachedAIResponse(
  records: AIResponseCache[],
  userId: string,
  learnerId: string,
  requestType: AIResponseCache['requestType'],
  sourceId?: string
): AIResponseCache | undefined {
  return records.find(record =>
    record.userId === userId
    && record.learnerId === learnerId
    && record.requestType === requestType
    && (sourceId === undefined || record.sourceId === sourceId)
  )
}

export function createAIResponseCacheId(
  userId: string,
  learnerId: string,
  requestType: AIResponseCache['requestType'],
  sourceId: string
): string {
  return `${userId}:${requestType}:${learnerId}:${sourceId}`
}
