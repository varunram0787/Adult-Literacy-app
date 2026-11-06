import type { AttendanceEvent, DropoutRiskAssessment, Learner } from '../types'

export interface DropoutRuleOptions {
  referenceDate?: string // YYYY-MM-DD, defaults to today
  minSessionsForRateCheck?: number // default 2
}

/**
 * Pure function to evaluate dropout risk on-device from offline IndexedDB records.
 * 
 * Rules:
 * 1. Absent 3+ consecutive sessions
 * 2. Attendance below 50% over the last 14 days (with >= minSessions)
 * 3. No session attended in the last 7 days (where sessions were conducted)
 */
export function evaluateDropoutRisk(
  _learner: Learner,
  eventsForLearner: AttendanceEvent[],
  batchSessionDates: string[],
  options: DropoutRuleOptions = {}
): DropoutRiskAssessment {
  const refDateStr = options.referenceDate || new Date().toISOString().slice(0, 10)
  const minSessions = options.minSessionsForRateCheck ?? 2

  // 1. Resolve append-only attendance events to get latest status per date
  const latestByDate = new Map<string, AttendanceEvent>()
  for (const ev of eventsForLearner) {
    if (ev.deleted || ev.batchId !== _learner.batchId) continue
    const existing = latestByDate.get(ev.date)
    const parsedEventTimestamp = Date.parse(ev.timestamp)
    const parsedExistingTimestamp = existing
      ? Date.parse(existing.timestamp)
      : Number.NEGATIVE_INFINITY
    const eventTimestamp = Number.isNaN(parsedEventTimestamp)
      ? Number.NEGATIVE_INFINITY
      : parsedEventTimestamp
    const existingTimestamp = Number.isNaN(parsedExistingTimestamp)
      ? Number.NEGATIVE_INFINITY
      : parsedExistingTimestamp
    if (
      !existing ||
      eventTimestamp > existingTimestamp ||
      (eventTimestamp === existingTimestamp && ev.id.localeCompare(existing.id) > 0)
    ) {
      latestByDate.set(ev.date, ev)
    }
  }

  // 2. Identify all session dates held for this batch up to the reference date
  const sortedSessions = [...new Set(batchSessionDates)]
    .filter(d => d <= refDateStr && d >= _learner.createdAt.slice(0, 10))
    .sort((a, b) => a.localeCompare(b)) // ascending

  const totalRecordedSessions = sortedSessions.length

  if (totalRecordedSessions === 0) {
    return {
      isAtRisk: false,
      riskLevel: 'none',
      reasons: [],
      metrics: {
        consecutiveAbsences: 0,
        last14DaysRate: 100,
        totalSessionsLast14Days: 0,
        daysSinceLastAttendance: 0,
        totalRecordedSessions: 0
      }
    }
  }

  // 3. Count consecutive absences backwards from most recent session
  let consecutiveAbsences = 0
  for (let i = sortedSessions.length - 1; i >= 0; i--) {
    const d = sortedSessions[i]
    const mark = latestByDate.get(d)
    const status = mark ? mark.status : 'absent' // unmarked in held session considered absent
    if (status === 'absent') {
      consecutiveAbsences++
    } else {
      break
    }
  }

  // 4. Calculate attendance rate in last 14 days
  const refTime = new Date(refDateStr + 'T23:59:59Z').getTime()
  const fourteenDaysAgoStr = new Date(refTime - 13 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
  const sevenDaysAgoStr = new Date(refTime - 6 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)

  const sessionsLast14Days = sortedSessions.filter(d => d >= fourteenDaysAgoStr && d <= refDateStr)
  let present14Days = 0
  for (const d of sessionsLast14Days) {
    const mark = latestByDate.get(d)
    if (mark && mark.status === 'present') {
      present14Days++
    }
  }

  const rate14Days = sessionsLast14Days.length > 0
    ? Math.round((present14Days / sessionsLast14Days.length) * 100)
    : 100

  // 5. Check attendance in last 7 days
  const sessionsLast7Days = sortedSessions.filter(d => d >= sevenDaysAgoStr && d <= refDateStr)
  let present7Days = 0
  for (const d of sessionsLast7Days) {
    const mark = latestByDate.get(d)
    if (mark && mark.status === 'present') {
      present7Days++
    }
  }

  // Calculate days since last attended session
  let lastAttendedDate: string | null = null
  for (let i = sortedSessions.length - 1; i >= 0; i--) {
    const d = sortedSessions[i]
    const mark = latestByDate.get(d)
    if (mark && mark.status === 'present') {
      lastAttendedDate = d
      break
    }
  }

  const daysSinceLastAttendance = lastAttendedDate
    ? Math.max(0, Math.floor((refTime - new Date(lastAttendedDate + 'T00:00:00Z').getTime()) / (24 * 60 * 60 * 1000)))
    : totalRecordedSessions * 2 // Default penalty if never attended

  // 6. Evaluate rules
  const reasons: string[] = []

  // Rule 1: Absent 3+ consecutive sessions
  if (consecutiveAbsences >= 3) {
    reasons.push('dropout.reasonConsecutive')
  }

  // Rule 2: Attendance below 50% over last 14 days (minimum 2 sessions)
  if (sessionsLast14Days.length >= minSessions && rate14Days < 50) {
    reasons.push('dropout.reasonLowRate')
  }

  // Rule 3: No session attended in 7 days despite sessions occurring
  if (sessionsLast7Days.length > 0 && present7Days === 0) {
    reasons.push('dropout.reasonNoAttendance7d')
  }

  const isAtRisk = reasons.length > 0

  let riskLevel: DropoutRiskAssessment['riskLevel'] = 'none'
  if (isAtRisk) {
    if (consecutiveAbsences >= 4 || reasons.length >= 2) {
      riskLevel = 'high'
    } else if (reasons.length === 1) {
      riskLevel = 'medium'
    } else {
      riskLevel = 'low'
    }
  }

  return {
    isAtRisk,
    riskLevel,
    reasons,
    metrics: {
      consecutiveAbsences,
      last14DaysRate: rate14Days,
      totalSessionsLast14Days: sessionsLast14Days.length,
      daysSinceLastAttendance,
      totalRecordedSessions
    }
  }
}
