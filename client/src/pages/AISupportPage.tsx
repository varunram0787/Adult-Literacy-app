import React, { useEffect, useMemo, useState } from 'react'
import { v4 as uuidv4 } from 'uuid'
import { AlertCircle, Brain, WifiOff } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'
import { curriculum } from '../data/curriculum'
import { db } from '../db/db'
import { useAuth } from '../context/AuthContext'
import { getActiveSession } from '../services/auth'
import { createAIResponseCacheId, getCachedAIResponse } from '../services/aiCache'
import { syncManager } from '../services/syncManager'
import type {
  AIConsentEvent,
  AIAssessmentFeedback,
  AILearnerAnalysis,
  AIResponseCache,
  Assessment,
  Learner,
  AIVolunteerAssistantResult
} from '../types'

const analysisSchema = z.object({
  summary: z.string(),
  strengths: z.array(z.string()),
  areasForImprovement: z.array(z.string()),
  strugglingTopics: z.array(z.string()),
  revisionActivities: z.array(z.string()),
  recommendedLessons: z.array(z.object({ lessonId: z.string(), reason: z.string() })),
  volunteerActions: z.array(z.string()),
  evidence: z.object({
    assessmentCount: z.number(),
    lessonAttemptCount: z.number(),
    currentLevel: z.number()
  }),
  language: z.enum(['en', 'kn', 'hi']),
  generatedAt: z.string()
})

const feedbackSchema = z.object({
  encouragement: z.string(),
  explanation: z.string(),
  practiceLessonId: z.string().nullable(),
  nextStep: z.string(),
  evidence: z.object({ officialResultUnchanged: z.literal(true) }),
  language: z.enum(['en', 'kn', 'hi']),
  generatedAt: z.string()
})

const assistantSchema = z.object({
  summary: z.string(),
  supportActions: z.array(z.string()),
  lessonIds: z.array(z.string()),
  language: z.enum(['en', 'kn', 'hi']),
  generatedAt: z.string()
})

const topicOptions = [
  'general_progress',
  'letter_recognition',
  'everyday_words',
  'sentences',
  'short_messages',
  'practical_lists'
] as const
const topicSchema = z.enum(topicOptions)
type Topic = z.infer<typeof topicSchema>

const currentTimestamp = () => new Date().toISOString()

const lessonTitle = (lessonId: string, language: Learner['language']) => {
  const lesson = curriculum.find(item => item.id === lessonId)
  return lesson?.content[language].title ?? lessonId
}

export const AISupportPage: React.FC = () => {
  const { t, i18n } = useTranslation()
  const { user, isOnline } = useAuth()
  const [learners, setLearners] = useState<Learner[]>([])
  const [loadedLearnersUserId, setLoadedLearnersUserId] = useState('')
  const [selectedLearnerId, setSelectedLearnerId] = useState('')
  const [consentEvents, setConsentEvents] = useState<AIConsentEvent[]>([])
  const [loadedLearnerDataId, setLoadedLearnerDataId] = useState('')
  const [loadedLearnerUserId, setLoadedLearnerUserId] = useState('')
  const [assessments, setAssessments] = useState<Assessment[]>([])
  const [selectedAssessmentId, setSelectedAssessmentId] = useState('')
  const [loadedFeedbackAssessmentId, setLoadedFeedbackAssessmentId] = useState('')
  const [analysis, setAnalysis] = useState<AILearnerAnalysis | null>(null)
  const [feedback, setFeedback] = useState<AIAssessmentFeedback | null>(null)
  const [assistantResult, setAssistantResult] = useState<AIVolunteerAssistantResult | null>(null)
  const [analysisCached, setAnalysisCached] = useState(false)
  const [feedbackCached, setFeedbackCached] = useState(false)
  const [consentConfirmed, setConsentConfirmed] = useState(false)
  const [groupLearnerIds, setGroupLearnerIds] = useState<string[]>([])
  const [topic, setTopic] = useState<Topic>('general_progress')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const selectedLearner = learners.find(learner => learner.id === selectedLearnerId)
  const learnerDataReady =
    loadedLearnerDataId === selectedLearnerId && loadedLearnerUserId === user?.id
  const latestConsent = useMemo(
    () => learnerDataReady
      ? [...consentEvents].sort((left, right) =>
        (right.recordedAt ?? right.createdAt).localeCompare(left.recordedAt ?? left.createdAt)
      )[0]
      : undefined,
    [consentEvents, learnerDataReady]
  )
  const latestAssessment = assessments.find(item => item.id === selectedAssessmentId)
  const languageCode = i18n.language.split('-')[0]
  const supportedLanguage: Learner['language'] =
    languageCode === 'kn' || languageCode === 'hi' || languageCode === 'en'
      ? languageCode
      : 'en'

  useEffect(() => {
    if (!user) return
    let active = true
    db.learners
      .filter(learner => !learner.deleted)
      .toArray()
      .then(records => {
        if (!active) return
        records.sort((left, right) => left.name.localeCompare(right.name))
        setLearners(records)
        setSelectedLearnerId(records[0]?.id ?? '')
        setGroupLearnerIds(records[0] ? [records[0].id] : [])
        setLoadedLearnersUserId(user.id)
      })
      .catch(() => {
        if (active) setError(t('ai.loadFailed'))
      })
    return () => {
      active = false
    }
  }, [user, t])

  useEffect(() => {
    if (!selectedLearnerId || !user) return

    let active = true
    Promise.all([
      db.aiConsentEvents.where('learnerId').equals(selectedLearnerId).toArray(),
      db.assessments.where('learnerId').equals(selectedLearnerId).toArray(),
      db.aiResponseCache.where('learnerId').equals(selectedLearnerId).toArray()
    ]).then(([events, learnerAssessments, cachedResults]) => {
      if (!active) return
      setConsentEvents(events.filter(event => !event.deleted))
      const sortedAssessments = learnerAssessments
        .filter(item => !item.deleted)
        .sort((left, right) => right.date.localeCompare(left.date))
      setAssessments(sortedAssessments)
      setSelectedAssessmentId(current =>
        sortedAssessments.some(item => item.id === current)
          ? current
          : sortedAssessments[0]?.id ?? ''
      )
      const cachedAnalysis = getCachedAIResponse(
        cachedResults,
        user.id,
        selectedLearnerId,
        'analysis'
      )
      const parsedAnalysis = cachedAnalysis
        ? analysisSchema.safeParse(cachedAnalysis.data)
        : null
      setAnalysis(parsedAnalysis?.success ? parsedAnalysis.data : null)
      setAnalysisCached(parsedAnalysis?.success === true)
      setLoadedLearnerDataId(selectedLearnerId)
      setLoadedLearnerUserId(user.id)
    }).catch(() => {
      if (active) setError(t('ai.loadFailed'))
    })
    return () => {
      active = false
    }
  }, [selectedLearnerId, user, t])

  useEffect(() => {
    if (!user || !selectedLearnerId || !selectedAssessmentId) return
    let active = true
    db.aiResponseCache.where('learnerId').equals(selectedLearnerId).toArray()
      .then(records => {
        if (!active) return
        const cached = getCachedAIResponse(
          records,
          user.id,
          selectedLearnerId,
          'assessment-feedback',
          selectedAssessmentId
        )
        const parsedFeedback = cached ? feedbackSchema.safeParse(cached.data) : null
        setFeedback(parsedFeedback?.success ? parsedFeedback.data : null)
        setFeedbackCached(parsedFeedback?.success === true)
        setLoadedFeedbackAssessmentId(selectedAssessmentId)
      })
      .catch(() => {
        if (active) setError(t('ai.loadFailed'))
      })
    return () => {
      active = false
    }
  }, [selectedLearnerId, selectedAssessmentId, user, t])

  const refreshConsentEvents = async (learnerId: string) => {
    const events = await db.aiConsentEvents.where('learnerId').equals(learnerId).toArray()
    setConsentEvents(events.filter(event => !event.deleted))
  }

  const recordConsent = async (action: AIConsentEvent['action']) => {
    if (!selectedLearner || !user || busy) return
    if (action === 'granted' && !consentConfirmed) {
      setError(t('ai.confirmConsentFirst'))
      return
    }
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const now = currentTimestamp()
      const event: AIConsentEvent = {
        id: uuidv4(),
        learnerId: selectedLearner.id,
        purpose: 'learner_ai_assistance',
        action,
        consentVersion: 'v1',
        createdAt: now,
        updatedAt: now,
        deviceId: await db.getDeviceId(),
        deleted: false,
        syncStatus: 'pending'
      }
      await db.writeWithOutbox(db.aiConsentEvents, 'aiConsent', 'create', event, 'add')
      setConsentConfirmed(false)
      await refreshConsentEvents(selectedLearner.id)
      if (navigator.onLine && isOnline) {
        await syncManager.syncForActiveSession()
        await refreshConsentEvents(selectedLearner.id)
      }
      setNotice(action === 'granted' ? t('ai.consentSaved') : t('ai.consentRevoked'))
    } catch (consentError) {
      setError(consentError instanceof Error ? consentError.message : t('ai.saveFailed'))
    } finally {
      setBusy(false)
    }
  }

  const ensureConsentSynchronized = async (targetLearners: Learner[]) => {
    for (const learner of targetLearners) {
      const events = await db.aiConsentEvents
        .where('learnerId')
        .equals(learner.id)
        .toArray()
      const latest = events
        .filter(event => !event.deleted)
        .sort((left, right) =>
          (right.recordedAt ?? right.createdAt).localeCompare(left.recordedAt ?? left.createdAt)
        )[0]
      if (!latest || latest.action !== 'granted') {
        throw new Error(t('ai.consentRequired'))
      }
      if (latest.syncStatus !== 'synced') {
        const syncResult = await syncManager.syncForActiveSession()
        const syncedEvent = await db.aiConsentEvents.get(latest.id)
        if (!syncResult.success && syncedEvent?.syncStatus !== 'synced') {
          throw new Error(t('ai.consentSyncRequired'))
        }
      }
    }
  }

  const requestAI = async <T,>(
    path: string,
    body: unknown,
    schema: z.ZodType<T>
  ): Promise<T> => {
    if (!isOnline || !navigator.onLine) throw new Error(t('ai.onlineRequired'))
    const activeSession = await getActiveSession()
    if (!activeSession?.token || activeSession.user.id !== user?.id) {
      throw new Error(t('ai.sessionRequired'))
    }
    const response = await fetch(path, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `******`
      },
      body: JSON.stringify(body)
    })
    let responseBody: unknown
    try {
      responseBody = await response.json()
    } catch {
      throw new Error(t('ai.invalidResponse'))
    }
    if (!response.ok) {
      const detail = typeof responseBody === 'object' && responseBody !== null
        && 'detail' in responseBody && typeof responseBody.detail === 'string'
        ? responseBody.detail
        : t('ai.requestFailed')
      throw new Error(detail)
    }
    const parsed = schema.safeParse(responseBody)
    if (!parsed.success) throw new Error(t('ai.invalidResponse'))
    return parsed.data
  }

  const handleAnalysis = async () => {
    if (!selectedLearner || !user || busy) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await ensureConsentSynchronized([selectedLearner])
      const result = await requestAI(
        `/api/ai/learners/${encodeURIComponent(selectedLearner.id)}/analysis`,
        {},
        analysisSchema
      )
      const cache: AIResponseCache = {
        id: createAIResponseCacheId(user.id, selectedLearner.id, 'analysis', selectedLearner.id),
        userId: user.id,
        learnerId: selectedLearner.id,
        requestType: 'analysis',
        sourceId: selectedLearner.id,
        data: result,
        cachedAt: currentTimestamp()
      }
      await db.aiResponseCache.put(cache)
      setAnalysis(result)
      setAnalysisCached(false)
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : t('ai.requestFailed'))
    } finally {
      setBusy(false)
    }
  }

  const handleFeedback = async () => {
    if (!selectedLearner || !latestAssessment || !user || busy) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await ensureConsentSynchronized([selectedLearner])
      const result = await requestAI(
        `/api/ai/learners/${encodeURIComponent(selectedLearner.id)}/assessments/${encodeURIComponent(latestAssessment.id)}/feedback`,
        {},
        feedbackSchema
      )
      const cache: AIResponseCache = {
        id: createAIResponseCacheId(
          user.id,
          selectedLearner.id,
          'assessment-feedback',
          latestAssessment.id
        ),
        userId: user.id,
        learnerId: selectedLearner.id,
        requestType: 'assessment-feedback',
        sourceId: latestAssessment.id,
        data: result,
        cachedAt: currentTimestamp()
      }
      await db.aiResponseCache.put(cache)
      setFeedback(result)
      setFeedbackCached(false)
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : t('ai.requestFailed'))
    } finally {
      setBusy(false)
    }
  }

  const handleVolunteerAssistant = async () => {
    if (!user || groupLearnerIds.length === 0 || busy) return
    const selectedGroup = learners.filter(learner => groupLearnerIds.includes(learner.id))
    setBusy(true)
    setError('')
    setNotice('')
    setAssistantResult(null)
    try {
      await ensureConsentSynchronized(selectedGroup)
      const result = await requestAI('/api/ai/assistant', {
        learnerIds: selectedGroup.map(learner => learner.id),
        topic,
        language: supportedLanguage
      }, assistantSchema)
      setAssistantResult(result)
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : t('ai.requestFailed'))
    } finally {
      setBusy(false)
    }
  }

  const toggleGroupLearner = (learnerId: string) => {
    setGroupLearnerIds(current => current.includes(learnerId)
      ? current.filter(id => id !== learnerId)
      : current.length < 20 ? [...current, learnerId] : current)
  }

  const renderLesson = (lessonId: string) => {
    if (!selectedLearner) return lessonId
    return lessonTitle(lessonId, selectedLearner.language)
  }

  if (!user || loadedLearnersUserId !== user.id) {
    return <div className="p-8 text-center text-sm text-slate-500">{t('common.loading')}</div>
  }

  if (!learners.length) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-slate-600">
        {t('ai.noLearners')}
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <header className="flex items-start gap-3">
        <div className="rounded-xl bg-violet-100 p-3 text-violet-800"><Brain className="h-6 w-6" /></div>
        <div>
          <h2 className="text-2xl font-bold text-slate-900">{t('ai.title')}</h2>
          <p className="mt-1 text-sm text-slate-600">{t('ai.subtitle')}</p>
        </div>
      </header>

      {!isOnline && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <WifiOff className="mt-0.5 h-5 w-5 shrink-0" />
          <p>{t('ai.offlineNotice')}</p>
        </div>
      )}
      {error && (
        <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {notice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
        <label htmlFor="ai-learner" className="mb-2 block text-sm font-bold text-slate-800">
          {t('ai.selectLearner')}
        </label>
        <select
          id="ai-learner"
          value={selectedLearnerId}
          onChange={event => {
            setSelectedLearnerId(event.target.value)
            setError('')
            setNotice('')
            setFeedback(null)
            setAssistantResult(null)
          }}
          className="min-h-12 w-full rounded-xl border border-slate-300 bg-white px-3"
        >
          {learners.map(learner => (
            <option key={learner.id} value={learner.id}>{learner.name} · {learner.village}</option>
          ))}
        </select>

        {selectedLearner && (
          <div className="mt-4 rounded-xl border border-sky-200 bg-sky-50 p-4">
            <h3 className="font-bold text-sky-950">{t('ai.consentTitle')}</h3>
            <p className="mt-1 text-sm text-sky-900">{t('ai.consentExplanation')}</p>
            <p className="mt-2 text-xs text-sky-800">
              {latestConsent?.action === 'granted'
                ? latestConsent.syncStatus === 'synced'
                  ? t('ai.consentGranted')
                  : t('ai.consentPending')
                : latestConsent?.action === 'revoked'
                  ? t('ai.consentRevokedStatus')
                  : t('ai.consentMissing')}
            </p>
            {latestConsent?.action !== 'granted' && (
              <>
                <label className="mt-3 flex items-start gap-2 text-sm text-slate-800">
                  <input
                    type="checkbox"
                    checked={consentConfirmed}
                    onChange={event => setConsentConfirmed(event.target.checked)}
                    className="mt-1 h-4 w-4"
                  />
                  <span>{t('ai.consentConfirmation')}</span>
                </label>
                <button
                  type="button"
                  disabled={!consentConfirmed || busy}
                  onClick={() => void recordConsent('granted')}
                  className="mt-3 min-h-11 rounded-xl bg-sky-800 px-4 py-2 font-semibold text-white disabled:opacity-50"
                >
                  {t('ai.recordConsent')}
                </button>
              </>
            )}
            {latestConsent?.action === 'granted' && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void recordConsent('revoked')}
                className="mt-3 min-h-11 rounded-xl border border-rose-300 px-4 py-2 font-semibold text-rose-800 disabled:opacity-50"
              >
                {t('ai.revokeConsent')}
              </button>
            )}
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-lg font-bold text-slate-900">{t('ai.analysisTitle')}</h3>
            <p className="text-sm text-slate-600">{t('ai.analysisDescription')}</p>
          </div>
          <button
            type="button"
            disabled={busy || !isOnline || !learnerDataReady || latestConsent?.action !== 'granted'}
            onClick={() => void handleAnalysis()}
            className="min-h-11 rounded-xl bg-violet-800 px-4 py-2 font-semibold text-white disabled:opacity-50"
          >
            {busy ? t('ai.generating') : t('ai.generateAnalysis')}
          </button>
        </div>
        {analysis && learnerDataReady && (
          <div className="mt-4 space-y-4 rounded-xl bg-violet-50 p-4 text-sm text-slate-800">
            <p className="font-medium">{analysis.summary}</p>
            {analysisCached && <p className="text-xs font-semibold text-amber-800">{t('ai.cachedResult')}</p>}
            <p className="text-xs text-slate-600">{t('ai.generatedAt', { time: analysis.generatedAt })}</p>
            <div>
              <h4 className="font-bold">{t('ai.strengths')}</h4>
              {analysis.strengths.length
                ? <ul className="list-disc pl-5">{analysis.strengths.map(item => <li key={item}>{t(`ai.topics.${item}`, { defaultValue: item })}</li>)}</ul>
                : <p>{t('ai.noEvidence')}</p>}
            </div>
            <div>
              <h4 className="font-bold">{t('ai.improvementAreas')}</h4>
              {analysis.areasForImprovement.length
                ? <ul className="list-disc pl-5">{analysis.areasForImprovement.map(item => <li key={item}>{t(`ai.topics.${item}`, { defaultValue: item })}</li>)}</ul>
                : <p>{t('ai.noEvidence')}</p>}
            </div>
            {analysis.strugglingTopics.length > 0 && (
              <div>
                <h4 className="font-bold">{t('ai.strugglingTopics')}</h4>
                <ul className="list-disc pl-5">{analysis.strugglingTopics.map(item => <li key={item}>{t(`ai.topics.${item}`, { defaultValue: item })}</li>)}</ul>
              </div>
            )}
            <div>
              <h4 className="font-bold">{t('ai.revisionActivities')}</h4>
              <ul className="list-disc pl-5">{analysis.revisionActivities.map((item, index) => <li key={`${index}-${item}`}>{item}</li>)}</ul>
            </div>
            <div>
              <h4 className="font-bold">{t('ai.recommendedLessons')}</h4>
              {analysis.recommendedLessons.length
                ? <ul className="list-disc pl-5">{analysis.recommendedLessons.map(item => (
                  <li key={item.lessonId}><strong>{renderLesson(item.lessonId)}:</strong> {item.reason}</li>
                ))}</ul>
                : <p>{t('ai.noLessonRecommendation')}</p>}
            </div>
            <div>
              <h4 className="font-bold">{t('ai.volunteerActions')}</h4>
              <ul className="list-disc pl-5">{analysis.volunteerActions.map((item, index) => <li key={`${index}-${item}`}>{item}</li>)}</ul>
            </div>
            <div>
              <h4 className="font-bold">{t('ai.evidence')}</h4>
              <ul className="list-disc pl-5">
                <li>{t('ai.assessmentEvidence', { count: analysis.evidence.assessmentCount })}</li>
                <li>{t('ai.lessonEvidence', { count: analysis.evidence.lessonAttemptCount })}</li>
                <li>{t('ai.levelEvidence', { level: analysis.evidence.currentLevel })}</li>
              </ul>
            </div>
            <p className="text-xs text-slate-600">{t('ai.suggestionDisclaimer')}</p>
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-lg font-bold text-slate-900">{t('ai.feedbackTitle')}</h3>
            <p className="text-sm text-slate-600">{t('ai.feedbackDescription')}</p>
          </div>
          <select
            aria-label={t('ai.selectAssessment')}
            value={selectedAssessmentId}
            onChange={event => {
              setSelectedAssessmentId(event.target.value)
              setFeedback(null)
            }}
            disabled={!assessments.length}
            className="min-h-11 rounded-xl border border-slate-300 bg-white px-3"
          >
            {assessments.map(item => (
              <option key={item.id} value={item.id}>
                {item.date} · {item.totalScore}/50
              </option>
            ))}
          </select>
        </div>
        {!assessments.length ? (
          <p className="mt-3 text-sm text-slate-600">{t('ai.noAssessment')}</p>
        ) : (
          <button
            type="button"
            disabled={busy || !isOnline || !learnerDataReady || latestConsent?.action !== 'granted'}
            onClick={() => void handleFeedback()}
            className="mt-3 min-h-11 rounded-xl bg-teal-800 px-4 py-2 font-semibold text-white disabled:opacity-50"
          >
            {busy ? t('ai.generating') : t('ai.generateFeedback')}
          </button>
        )}
        {feedback && loadedFeedbackAssessmentId === selectedAssessmentId && (
          <div className="mt-4 space-y-2 rounded-xl bg-teal-50 p-4 text-sm text-slate-800">
            {feedbackCached && <p className="text-xs font-semibold text-amber-800">{t('ai.cachedResult')}</p>}
            <p className="font-bold">{feedback.encouragement}</p>
            <p>{feedback.explanation}</p>
            {feedback.practiceLessonId && <p>{t('ai.practiceLesson')}: {renderLesson(feedback.practiceLessonId)}</p>}
            <p>{feedback.nextStep}</p>
            <p>{t('ai.officialResultUnchanged')}</p>
            <p className="text-xs text-slate-600">{t('ai.suggestionDisclaimer')}</p>
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
        <h3 className="text-lg font-bold text-slate-900">{t('ai.assistantTitle')}</h3>
        <p className="mb-3 text-sm text-slate-600">{t('ai.assistantDescription')}</p>
        <fieldset className="space-y-2">
          <legend className="mb-2 text-sm font-semibold">{t('ai.groupLearners')}</legend>
          <div className="max-h-48 space-y-1 overflow-y-auto rounded-xl border border-slate-200 p-3">
            {learners.map(learner => (
              <label key={learner.id} className="flex items-center gap-2 py-1 text-sm">
                <input
                  type="checkbox"
                  checked={groupLearnerIds.includes(learner.id)}
                  onChange={() => toggleGroupLearner(learner.id)}
                  className="h-4 w-4"
                />
                <span>{learner.name} · {learner.village}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <label className="min-w-52 flex-1 text-sm font-semibold">
            {t('ai.topic')}
            <select
              value={topic}
              onChange={event => {
                const parsedTopic = topicSchema.safeParse(event.target.value)
                if (parsedTopic.success) setTopic(parsedTopic.data)
              }}
              className="mt-1 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3"
            >
              {topicOptions.map(option => (
                <option key={option} value={option}>{t(`ai.topics.${option}`)}</option>
              ))}
            </select>
          </label>
          <button
            type="button"
            disabled={busy || !isOnline || groupLearnerIds.length === 0}
            onClick={() => void handleVolunteerAssistant()}
            className="min-h-11 rounded-xl bg-slate-800 px-4 py-2 font-semibold text-white disabled:opacity-50"
          >
            {busy ? t('ai.generating') : t('ai.askAssistant')}
          </button>
        </div>
        {assistantResult && (
          <div className="mt-4 space-y-2 rounded-xl bg-slate-50 p-4 text-sm">
            <p className="font-medium">{assistantResult.summary}</p>
            <ul className="list-disc pl-5">{assistantResult.supportActions.map((item, index) => <li key={`${index}-${item}`}>{item}</li>)}</ul>
            {assistantResult.lessonIds.length > 0 && (
              <p>{t('ai.relevantLessons')}: {assistantResult.lessonIds.map(renderLesson).join(', ')}</p>
            )}
            <p className="text-xs text-slate-600">{t('ai.suggestionDisclaimer')}</p>
          </div>
        )}
      </section>
    </div>
  )
}
