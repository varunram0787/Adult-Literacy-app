import { describe, expect, it } from 'vitest'
import { createAIResponseCacheId, getCachedAIResponse } from '../services/aiCache'
import type { AIResponseCache } from '../types'

const cacheRecord: AIResponseCache = {
  id: 'volunteer-a:analysis:learner-a:learner-a',
  userId: 'volunteer-a',
  learnerId: 'learner-a',
  requestType: 'analysis',
  sourceId: 'learner-a',
  data: {
    summary: 'A grounded summary',
    strengths: [],
    areasForImprovement: [],
    strugglingTopics: [],
    revisionActivities: [],
    recommendedLessons: [],
    volunteerActions: [],
    evidence: { assessmentCount: 1, lessonAttemptCount: 0, currentLevel: 1 },
    language: 'en',
    generatedAt: '2026-01-01T00:00:00Z'
  },
  cachedAt: '2026-01-01T00:00:00Z'
}

describe('AI response cache', () => {
  it('retrieves previously generated responses offline for the same user and learner', () => {
    expect(getCachedAIResponse(
      [cacheRecord],
      'volunteer-a',
      'learner-a',
      'analysis'
    )).toEqual(cacheRecord)
  })

  it('does not expose cached learner responses to another user or request', () => {
    expect(getCachedAIResponse(
      [cacheRecord],
      'volunteer-b',
      'learner-a',
      'analysis'
    )).toBeUndefined()
    expect(getCachedAIResponse(
      [cacheRecord],
      'volunteer-a',
      'learner-a',
      'assessment-feedback'
    )).toBeUndefined()
  })

  it('creates distinct keys for each assessment feedback result', () => {
    expect(createAIResponseCacheId(
      'volunteer-a',
      'learner-a',
      'assessment-feedback',
      'assessment-1'
    )).not.toBe(createAIResponseCacheId(
      'volunteer-a',
      'learner-a',
      'assessment-feedback',
      'assessment-2'
    ))
  })
})
