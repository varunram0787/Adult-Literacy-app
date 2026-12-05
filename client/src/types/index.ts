export type SyncStatus = 'pending' | 'synced'

export type Gender = 'female' | 'male' | 'other'

export type LiteracyLevel = 0 | 1 | 2 | 3 | 4

export interface BaseEntity {
  id: string
  createdAt: string
  updatedAt: string
  deviceId: string
  deleted: boolean
  syncStatus: SyncStatus
}

export interface Learner extends BaseEntity {
  name: string
  age: number
  gender: Gender
  village: string
  phone?: string
  language: 'en' | 'kn' | 'hi'
  baselineLevel: LiteracyLevel
  currentLevel: LiteracyLevel
  batchId: string
  fieldTimestamps: Record<string, string>
}

export interface Batch extends BaseEntity {
  name: string
  village: string
  volunteerId: string
  scheduleDescription: string
  scheduleDays?: number[]
  startTime?: string | null
  endTime?: string | null
  fieldTimestamps: Record<string, string>
}

export interface AttendanceEvent extends BaseEntity {
  learnerId: string
  batchId: string
  date: string // YYYY-MM-DD
  status: 'present' | 'absent'
  markedBy: string
  timestamp: string // ISO timestamp of when event occurred
}

export interface Assessment extends BaseEntity {
  learnerId: string
  batchId: string
  assessedBy: string
  date: string // YYYY-MM-DD
  letterScore: number // 0 - 10
  wordScore: number // 0 - 10
  sentenceScore: number // 0 - 10
  writingScore: number // 0 - 10
  numeracyScore: number // 0 - 10
  totalScore: number
  computedLevel: LiteracyLevel
  milestoneUnlocked?: string
  notes?: string
}

export interface LessonAttempt extends BaseEntity {
  learnerId: string
  batchId: string
  lessonId: string
  submittedBy: string
  attemptedAt: string
  answers: Record<string, number>
  score: number
  totalQuestions: number
  passed: boolean
}

export interface AIConsentEvent extends BaseEntity {
  learnerId: string
  purpose: 'learner_ai_assistance'
  action: 'granted' | 'revoked'
  consentVersion: 'v1'
  recordedAt?: string
  consentedBy?: string
}

export interface AILessonRecommendation {
  lessonId: string
  reason: string
}

export interface AILearnerAnalysis {
  summary: string
  strengths: string[]
  areasForImprovement: string[]
  strugglingTopics: string[]
  revisionActivities: string[]
  recommendedLessons: AILessonRecommendation[]
  volunteerActions: string[]
  evidence: {
    assessmentCount: number
    lessonAttemptCount: number
    currentLevel: number
  }
  language: 'en' | 'kn' | 'hi'
  generatedAt: string
}

export interface AIAssessmentFeedback {
  encouragement: string
  explanation: string
  practiceLessonId: string | null
  nextStep: string
  evidence: {
    officialResultUnchanged: boolean
  }
  language: 'en' | 'kn' | 'hi'
  generatedAt: string
}

export interface AIVolunteerAssistantResult {
  summary: string
  supportActions: string[]
  lessonIds: string[]
  language: 'en' | 'kn' | 'hi'
  generatedAt: string
}

export interface AIResponseCache {
  id: string
  userId: string
  learnerId: string
  requestType: 'analysis' | 'assessment-feedback'
  sourceId: string
  data: AILearnerAnalysis | AIAssessmentFeedback
  cachedAt: string
}

export interface OutreachLog extends BaseEntity {
  learnerId: string
  contactMethod: 'call' | 'whatsapp' | 'home_visit'
  reason: string
  notes: string
  outcome: 'resolved' | 'pending' | 'escalated'
  loggedBy: string
}

export interface OutboxItem {
  id: string
  entityType: 'learner' | 'batch' | 'attendanceEvent' | 'assessment' | 'lessonAttempt' | 'aiConsent' | 'outreachLog'
  entityId: string
  operation: 'create' | 'update' | 'delete'
  payload: any
  clientTimestamp: string
  retryCount: number
  lastAttempt?: string
  lastError?: string
  permanentError?: boolean
}

export interface MetaItem {
  key: string
  value: any
}

export interface User {
  id: string
  email: string
  fullName: string
  role: 'volunteer' | 'admin' | 'learner'
  assignedVillage?: string
  learnerId?: string
}

export interface CachedCredential {
  username: string
  saltHex: string
  hashHex: string
  sessionExpiresAt: number // timestamp ms (7 days)
  user: User
  token: string
}

export interface DropoutRiskAssessment {
  isAtRisk: boolean
  riskLevel: 'none' | 'low' | 'medium' | 'high'
  reasons: string[]
  metrics: {
    consecutiveAbsences: number
    last14DaysRate: number
    totalSessionsLast14Days: number
    daysSinceLastAttendance: number
    totalRecordedSessions: number
  }
}
