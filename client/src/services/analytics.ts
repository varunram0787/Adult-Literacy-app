import type {
  Assessment,
  AttendanceEvent,
  Batch,
  Learner
} from '../types'
import { evaluateDropoutRisk } from './dropoutRisk'

export interface AnalyticsData {
  totalLearners: number
  totalBatches: number
  attendanceRecords: number
  assessmentCount: number
  overallAttendanceRate: number | null
  atRiskCount: number
  levelFunnel: Array<{ level: string; count: number; name: string }>
  villageAttendance: Array<{
    village: string
    rate: number | null
    learners: number
    attendanceRecords: number
  }>
  batchAttendance: Array<{
    batchId: string
    batch: string
    village: string
    rate: number | null
    learners: number
    attendanceRecords: number
  }>
  volunteerActivity: Array<{
    volunteer: string
    sessions: number
    assessments: number
  }>
  attendanceMethod: string
  riskRule: string
  calculatedAt: string
}

function latestAttendance(events: AttendanceEvent[]): AttendanceEvent[] {
  const latest = new Map<string, AttendanceEvent>()
  for (const event of events) {
    if (event.deleted) continue
    const key = `${event.learnerId}\u0000${event.batchId}\u0000${event.date}`
    const current = latest.get(key)
    const parsedEventTimestamp = Date.parse(event.timestamp)
    const parsedCurrentTimestamp = current ? Date.parse(current.timestamp) : Number.NEGATIVE_INFINITY
    const eventTimestamp = Number.isNaN(parsedEventTimestamp)
      ? Number.NEGATIVE_INFINITY
      : parsedEventTimestamp
    const currentTimestamp = Number.isNaN(parsedCurrentTimestamp)
      ? Number.NEGATIVE_INFINITY
      : parsedCurrentTimestamp
    if (
      !current ||
      eventTimestamp > currentTimestamp ||
      (eventTimestamp === currentTimestamp && event.id.localeCompare(current.id) > 0)
    ) {
      latest.set(key, event)
    }
  }
  return [...latest.values()]
}

function rate(present: number, records: number): number | null {
  return records > 0 ? Math.round((present / records) * 100) : null
}

export function calculateAnalytics(
  learners: Learner[],
  batches: Batch[],
  attendance: AttendanceEvent[],
  assessments: Assessment[],
  referenceDate = new Date().toISOString().slice(0, 10)
): AnalyticsData {
  const activeLearners = learners.filter(learner => !learner.deleted)
  const activeBatches = batches.filter(batch => !batch.deleted)
  const activeLearnerIds = new Set(activeLearners.map(learner => learner.id))
  const activeBatchIds = new Set(activeBatches.map(batch => batch.id))
  const batchById = new Map(activeBatches.map(batch => [batch.id, batch]))
  const levels = [
    'Level 0: Non-reader',
    'Level 1: Letter Recognition',
    'Level 2: Word Reading',
    'Level 3: Sentence Reading',
    'Level 4: Paragraphs Mastery'
  ]
  const levelCounts = [0, 0, 0, 0, 0]
  for (const learner of activeLearners) {
    if (Number.isInteger(learner.currentLevel) && learner.currentLevel >= 0 && learner.currentLevel <= 4) {
      levelCounts[learner.currentLevel]++
    }
  }
  const levelFunnel = levelCounts.map((count, index) => ({
    level: `L${index}`,
    count,
    name: levels[index]
  }))

  const villageStats = new Map<string, { present: number; records: number; learners: number }>()
  for (const learner of activeLearners) {
    const village = learner.village || batchById.get(learner.batchId)?.village || 'Unknown'
    const stats = villageStats.get(village) ?? { present: 0, records: 0, learners: 0 }
    stats.learners++
    villageStats.set(village, stats)
  }

  const batchStats = new Map(activeBatches.map(batch => [
    batch.id,
    { present: 0, records: 0, learners: 0 }
  ]))
  for (const learner of activeLearners) {
    const stats = batchStats.get(learner.batchId)
    if (stats) stats.learners++
  }

  const latestEvents = latestAttendance(attendance).filter(event =>
    activeLearnerIds.has(event.learnerId) && activeBatchIds.has(event.batchId)
  )
  const sessionDatesByBatch = new Map<string, string[]>()
  const eventsByLearner = new Map<string, AttendanceEvent[]>()
  const volunteerSessions = new Map<string, Set<string>>()
  let presentRecords = 0

  for (const event of latestEvents) {
    const batch = batchById.get(event.batchId)
    if (!batch) continue
    const villageStatsForEvent = villageStats.get(batch.village) ?? {
      present: 0,
      records: 0,
      learners: 0
    }
    villageStatsForEvent.records++
    const currentBatchStats = batchStats.get(event.batchId)
    if (currentBatchStats) currentBatchStats.records++
    if (event.status === 'present') {
      villageStatsForEvent.present++
      if (currentBatchStats) currentBatchStats.present++
      presentRecords++
    }
    villageStats.set(batch.village, villageStatsForEvent)

    const dates = sessionDatesByBatch.get(event.batchId) ?? []
    if (!dates.includes(event.date)) dates.push(event.date)
    sessionDatesByBatch.set(event.batchId, dates)

    const learnerEvents = eventsByLearner.get(event.learnerId) ?? []
    learnerEvents.push(event)
    eventsByLearner.set(event.learnerId, learnerEvents)

    const volunteer = event.markedBy || 'Unknown volunteer'
    const sessions = volunteerSessions.get(volunteer) ?? new Set<string>()
    sessions.add(`${event.batchId}\u0000${event.date}`)
    volunteerSessions.set(volunteer, sessions)
  }

  const assessmentCounts = new Map<string, number>()
  for (const assessment of assessments) {
    if (
      assessment.deleted ||
      !activeLearnerIds.has(assessment.learnerId) ||
      !activeBatchIds.has(assessment.batchId)
    ) continue
    const volunteer = assessment.assessedBy || 'Unknown volunteer'
    assessmentCounts.set(volunteer, (assessmentCounts.get(volunteer) ?? 0) + 1)
  }

  const volunteerNames = new Set([...volunteerSessions.keys(), ...assessmentCounts.keys()])
  const volunteerActivity = [...volunteerNames].sort().map(volunteer => ({
    volunteer,
    sessions: volunteerSessions.get(volunteer)?.size ?? 0,
    assessments: assessmentCounts.get(volunteer) ?? 0
  }))

  const atRiskCount = activeLearners.filter(learner =>
    evaluateDropoutRisk(
      learner,
      eventsByLearner.get(learner.id) ?? [],
      sessionDatesByBatch.get(learner.batchId) ?? [],
      { referenceDate }
    ).isAtRisk
  ).length

  const villageAttendance = [...villageStats.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([village, stats]) => ({
      village,
      rate: rate(stats.present, stats.records),
      learners: stats.learners,
      attendanceRecords: stats.records
    }))
  const batchAttendance = activeBatches.map(batch => {
    const stats = batchStats.get(batch.id) ?? { present: 0, records: 0, learners: 0 }
    return {
      batchId: batch.id,
      batch: batch.name,
      village: batch.village,
      rate: rate(stats.present, stats.records),
      learners: stats.learners,
      attendanceRecords: stats.records
    }
  })

  return {
    totalLearners: activeLearners.length,
    totalBatches: activeBatches.length,
    attendanceRecords: latestEvents.length,
    assessmentCount: [...assessmentCounts.values()].reduce((sum, count) => sum + count, 0),
    overallAttendanceRate: rate(presentRecords, latestEvents.length),
    atRiskCount,
    levelFunnel,
    villageAttendance,
    batchAttendance,
    volunteerActivity,
    attendanceMethod: 'Latest non-deleted mark per learner, batch, and date',
    riskRule: 'Attendance-based dropout rules from recorded batch sessions',
    calculatedAt: new Date().toISOString()
  }
}
