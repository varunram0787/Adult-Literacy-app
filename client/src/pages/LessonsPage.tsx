import React, { useEffect, useMemo, useState } from 'react'
import { v4 as uuidv4 } from 'uuid'
import { BookOpen, CheckCircle2, Circle, WifiOff } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { curriculum, getCurriculumLanguage } from '../data/curriculum'
import { db } from '../db/db'
import { useAuth } from '../context/AuthContext'
import { gradeLessonAnswers, type LessonResult } from '../services/lessonProgress'
import { syncManager } from '../services/syncManager'
import type { Learner, LessonAttempt } from '../types'

export const LessonsPage: React.FC = () => {
  const { t } = useTranslation()
  const { user, isOnline } = useAuth()
  const [learners, setLearners] = useState<Learner[]>([])
  const [selectedLearnerId, setSelectedLearnerId] = useState('')
  const [attempts, setAttempts] = useState<LessonAttempt[]>([])
  const [selectedLessonId, setSelectedLessonId] = useState('')
  const [answers, setAnswers] = useState<Record<string, number>>({})
  const [saving, setSaving] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [feedback, setFeedback] = useState<LessonResult | null>(null)

  useEffect(() => {
    let active = true
    db.learners
      .filter(learner => !learner.deleted)
      .toArray()
      .then(records => {
        if (!active) return
        setLearners(records)
        setSelectedLearnerId(records[0]?.id ?? '')
      })
      .catch(() => {
        if (active) setError(t('lessons.loadFailed'))
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [t])

  useEffect(() => {
    if (!selectedLearnerId) return
    let active = true
    db.lessonAttempts
      .where('learnerId')
      .equals(selectedLearnerId)
      .and(attempt => !attempt.deleted)
      .toArray()
      .then(records => {
        if (!active) return
        records.sort((left, right) =>
          right.attemptedAt.localeCompare(left.attemptedAt)
        )
        setAttempts(records)
      })
      .catch(() => {
        if (active) setError(t('lessons.loadFailed'))
      })
    return () => {
      active = false
    }
  }, [selectedLearnerId, t])

  const selectedLearner = learners.find(learner => learner.id === selectedLearnerId)
  const availableLessons = useMemo(
    () => curriculum.filter(lesson => lesson.level <= (selectedLearner?.currentLevel ?? -1)),
    [selectedLearner]
  )
  const selectedLesson =
    availableLessons.find(lesson => lesson.id === selectedLessonId) ?? availableLessons[0]
  const contentLanguage = getCurriculumLanguage(selectedLearner?.language)
  const lessonContent = selectedLesson?.content[contentLanguage]
  const completedLessonIds = new Set(
    attempts.filter(attempt => attempt.passed).map(attempt => attempt.lessonId)
  )
  const selectedLessonAttempts = selectedLesson
    ? attempts.filter(attempt => attempt.lessonId === selectedLesson.id)
    : []
  const latestResult = selectedLessonAttempts[0]
  const answeredAllQuestions = Boolean(
    lessonContent &&
    lessonContent.questions.every(question =>
      Number.isInteger(answers[question.id])
    )
  )

  const selectLesson = (lessonId: string) => {
    setSelectedLessonId(lessonId)
    setAnswers({})
    setFeedback(null)
    setError('')
  }

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!selectedLearner || !selectedLesson || !lessonContent || saving) return

    setSaving(true)
    setError('')
    try {
      const result = gradeLessonAnswers(selectedLesson, answers)
      const now = new Date().toISOString()
      const deviceId = await db.getDeviceId()
      const attempt: LessonAttempt = {
        id: uuidv4(),
        learnerId: selectedLearner.id,
        batchId: selectedLearner.batchId,
        lessonId: selectedLesson.id,
        submittedBy: user?.fullName || 'Volunteer',
        attemptedAt: now,
        answers,
        ...result,
        createdAt: now,
        updatedAt: now,
        deviceId,
        deleted: false,
        syncStatus: 'pending'
      }
      await db.writeWithOutbox(
        db.lessonAttempts,
        'lessonAttempt',
        'create',
        attempt,
        'add'
      )
      setAttempts(current => [attempt, ...current])
      setFeedback(result)
      setAnswers({})
      if (navigator.onLine && isOnline) {
        void syncManager.syncForActiveSession()
      }
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : t('lessons.saveFailed')
      )
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return (
      <div className="p-12 text-center text-slate-400">
        <span className="inline-block animate-spin h-6 w-6 border-2 border-teal-700 border-t-transparent rounded-full mb-2" />
        <p className="text-xs font-semibold">{t('common.loading')}</p>
      </div>
    )
  }

  return (
    <div className="space-y-5">
      <header>
        <h2 className="text-xl sm:text-2xl font-bold text-slate-900">
          {t('lessons.title')}
        </h2>
        <p className="text-xs sm:text-sm text-slate-600">{t('lessons.subtitle')}</p>
      </header>

      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
        <label
          htmlFor="lesson-learner"
          className="mb-1 block text-xs font-bold uppercase tracking-wider text-slate-600"
        >
          {t('lessons.selectLearner')}
        </label>
        {learners.length > 0 ? (
          <select
            id="lesson-learner"
            value={selectedLearnerId}
            onChange={event => {
              setSelectedLearnerId(event.target.value)
              setAttempts([])
              setSelectedLessonId('')
              setAnswers({})
              setFeedback(null)
              setError('')
            }}
            className="touch-target w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-900"
          >
            {learners.map(learner => (
              <option key={learner.id} value={learner.id}>
                {learner.name} · {learner.village}
              </option>
            ))}
          </select>
        ) : (
          <p className="text-sm text-slate-600">{t('lessons.noLearners')}</p>
        )}
      </div>

      {!isOnline && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          <WifiOff className="h-4 w-4 shrink-0" />
          <span>{t('lessons.offlineNote')}</span>
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
          {error}
        </div>
      )}

      {selectedLearner && (
        <section className="rounded-2xl border border-teal-100 bg-teal-50 p-4">
          <p className="text-sm font-bold text-teal-950">
            {t('lessons.currentLevel', {
              level: t(`learners.level${selectedLearner.currentLevel}`)
            })}
          </p>
          <p className="mt-1 text-xs text-teal-900">
            {t('lessons.progress', {
              completed: availableLessons.filter(lesson =>
                completedLessonIds.has(lesson.id)
              ).length,
              total: availableLessons.length
            })}
          </p>
          <p className="mt-2 text-xs text-teal-900">
            {t('lessons.noAutomaticLevelChange')}
          </p>
        </section>
      )}

      {selectedLearner && availableLessons.length === 0 && (
        <p className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-600">
          {t('lessons.noLessons')}
        </p>
      )}

      {selectedLearner && availableLessons.length > 0 && (
        <>
          <section aria-labelledby="available-lessons-heading">
            <h3
              id="available-lessons-heading"
              className="mb-2 text-sm font-bold uppercase tracking-wider text-slate-600"
            >
              {t('lessons.availableLessons')}
            </h3>
            <div className="grid gap-2 sm:grid-cols-2">
              {availableLessons.map(lesson => {
                const isComplete = completedLessonIds.has(lesson.id)
                const content = lesson.content[contentLanguage]
                const isSelected = selectedLesson?.id === lesson.id
                return (
                  <button
                    key={lesson.id}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => selectLesson(lesson.id)}
                    className={`touch-target flex min-h-14 items-center gap-3 rounded-xl border p-3 text-left ${
                      isSelected
                        ? 'border-teal-700 bg-teal-50'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    {isComplete
                      ? <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-700" />
                      : <Circle className="h-5 w-5 shrink-0 text-slate-400" />}
                    <span className="min-w-0 flex-1">
                      <span className="block text-xs font-bold text-slate-500">
                        {t(`learners.level${lesson.level}`)}
                      </span>
                      <span className="block text-sm font-semibold text-slate-900">
                        {content.title}
                      </span>
                    </span>
                    <span className="sr-only">
                      {isComplete ? t('lessons.complete') : t('lessons.notComplete')}
                    </span>
                  </button>
                )
              })}
            </div>
          </section>

          {selectedLesson && lessonContent && (
            <article
              lang={contentLanguage}
              className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-6"
            >
              <header className="flex items-start gap-3">
                <BookOpen className="mt-1 h-5 w-5 shrink-0 text-teal-700" />
                <div>
                  <h3 className="text-lg font-bold text-slate-900">
                    {lessonContent.title}
                  </h3>
                  <p className="mt-1 text-sm text-slate-700">
                    <strong>{t('lessons.objective')}:</strong> {lessonContent.objective}
                  </p>
                </div>
              </header>

              <section>
                <h4 className="text-sm font-bold text-slate-800">{t('lessons.guidance')}</h4>
                <ol className="mt-1 list-decimal space-y-1 pl-5 text-sm text-slate-700">
                  {lessonContent.guidance.map(step => <li key={step}>{step}</li>)}
                </ol>
              </section>

              <section>
                <h4 className="text-sm font-bold text-slate-800">{t('lessons.examples')}</h4>
                <ul className="mt-1 space-y-1 text-sm text-slate-700">
                  {lessonContent.examples.map(example => (
                    <li key={example} className="rounded-lg bg-slate-50 p-2">{example}</li>
                  ))}
                </ul>
              </section>

              <form onSubmit={handleSubmit} className="space-y-4 border-t border-slate-200 pt-4">
                <div>
                  <h4 className="text-base font-bold text-slate-900">
                    {t('lessons.knowledgeCheck')}
                  </h4>
                  <p className="text-xs text-slate-600">{t('lessons.answerEveryQuestion')}</p>
                </div>
                {lessonContent.questions.map((question, questionIndex) => (
                  <fieldset key={question.id} className="space-y-2">
                    <legend className="text-sm font-semibold text-slate-900">
                      {questionIndex + 1}. {question.prompt}
                    </legend>
                    <div className="grid gap-2">
                      {question.options.map((option, optionIndex) => (
                        <label
                          key={`${question.id}-${optionIndex}`}
                          className="touch-target flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-800 hover:bg-slate-50"
                        >
                          <input
                            type="radio"
                            name={`${selectedLesson.id}-${question.id}`}
                            checked={answers[question.id] === optionIndex}
                            onChange={() => {
                              setAnswers(current => ({ ...current, [question.id]: optionIndex }))
                              setFeedback(null)
                            }}
                            className="h-4 w-4 accent-teal-700"
                          />
                          {option}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                ))}
                <button
                  type="submit"
                  disabled={!answeredAllQuestions || saving}
                  className="touch-target w-full rounded-xl bg-teal-700 px-4 py-3 text-sm font-bold text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
                >
                  {saving ? t('lessons.saving') : t('lessons.submit')}
                </button>
              </form>

              {(feedback || latestResult) && (
                <div
                  role="status"
                  className={`rounded-xl border p-3 ${
                    (feedback?.passed ?? latestResult?.passed)
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                      : 'border-amber-200 bg-amber-50 text-amber-950'
                  }`}
                >
                  <p className="text-sm font-bold">
                    {(feedback?.passed ?? latestResult?.passed)
                      ? t('lessons.passed')
                      : t('lessons.retry')}
                  </p>
                  <p className="mt-1 text-xs">
                    {t('lessons.score', {
                      score: feedback?.score ?? latestResult?.score ?? 0,
                      total: feedback?.totalQuestions ?? latestResult?.totalQuestions ?? 0
                    })}
                  </p>
                  <p className="mt-1 text-xs">
                    {t('lessons.attempts', { count: selectedLessonAttempts.length })}
                  </p>
                </div>
              )}
            </article>
          )}
        </>
      )}
    </div>
  )
}

export default LessonsPage
