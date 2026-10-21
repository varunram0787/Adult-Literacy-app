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
  entityType: 'learner' | 'batch' | 'attendanceEvent' | 'assessment' | 'outreachLog'
  entityId: string
  operation: 'create' | 'update' | 'delete'
  payload: any
  clientTimestamp: string
  retryCount: number
  lastAttempt?: string
  lastError?: string
}

export interface MetaItem {
  key: string
  value: any
}

export interface User {
  id: string
  email: string
  fullName: string
  role: 'volunteer' | 'admin'
  assignedVillage?: string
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
