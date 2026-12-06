import React, { useEffect, useState } from 'react'
import { BookOpen, CalendarDays, ClipboardList, LogOut, Volume2, WifiOff } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '../context/AuthContext'
import { db } from '../db/db'
import { curriculum } from '../data/curriculum'

interface LearnerHomeData {
  learner: { id: string; name: string; currentLevel: number; village: string }
  batch: { id: string; name: string; scheduleDescription: string }
  upcomingSessions: Array<{ date: string; startTime: string; endTime: string }>
  assignments?: LearnerAssignment[]
}

interface LearnerAssignment {
  id: string
  title: string
  assignedAt: string
  deadline: string
  status: 'assigned' | 'in_progress' | 'completed'
  completedQuestions: number
  totalQuestions: number
  score?: number | null
  questions?: Array<{ id: string; prompt: string; options: string[] }>
}

export const LearnerDashboardPage: React.FC = () => {
  const { t, i18n } = useTranslation()
  const { user, session, isOnline, logout } = useAuth()
  const [home, setHome] = useState<LearnerHomeData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [activeTab, setActiveTab] = useState<'home' | 'assignments'>('home')
  const [answers, setAnswers] = useState<Record<string, Record<string, number>>>({})
  const [openAssignment, setOpenAssignment] = useState<string | null>(null)
  const [submissionMessage, setSubmissionMessage] = useState('')

  useEffect(() => {
    let active = true
    const load = async () => {
      if (!user?.learnerId) {
        setError('auth.demoLearnerUnavailable')
        setLoading(false)
        return
      }
      const cacheKey = `learner_home_${user.learnerId}`
      try {
        if (!isOnline) throw new Error('offline')
        const savedDrafts = await db.meta.where('key').startsWith(`learner_quiz_draft_${user.learnerId}_`).toArray()
        if (active) setAnswers(Object.fromEntries(savedDrafts.map(draft => [String(draft.key).split('_').slice(4).join('_'), draft.value])))
        const pendingDrafts = await db.meta.where('key').startsWith(`learner_quiz_submission_${user.learnerId}_`).toArray()
        for (const draft of pendingDrafts) {
          const parts = String(draft.key).split('_')
          const assignmentId = parts.slice(4).join('_')
          try {
            const sent = await fetch(`/api/assignments/${assignmentId}/submit`, {
              method: 'POST', headers: { 'Content-Type': 'application/json', ...(session?.token ? { Authorization: `Bearer ${session.token}` } : {}) },
              body: JSON.stringify({ answers: draft.value })
            })
            if (sent.ok) {
              await db.meta.delete(draft.key)
              await db.meta.delete(`learner_quiz_draft_${user.learnerId}_${assignmentId}`)
            }
          } catch { /* preserve the local draft for the next connection */ }
        }
        const response = await fetch('/api/learner/home', {
          headers: session?.token ? { Authorization: `Bearer ${session.token}` } : {}
        })
        if (!response.ok) throw new Error('Could not load learner information')
        const data = await response.json() as LearnerHomeData
        await db.meta.put({ key: cacheKey, value: data })
        if (active) setHome(data)
      } catch {
        const cached = await db.meta.get(cacheKey)
        if (active && cached?.value) setHome(cached.value as LearnerHomeData)
        else if (active) setError(isOnline ? 'learnerHome.loadError' : 'learnerHome.loadError')
      } finally {
        if (active) setLoading(false)
      }
    }
    void load()
    return () => { active = false }
  }, [isOnline, session?.token, user?.learnerId])

  const chooseAnswer = async (assignmentId: string, questionId: string, optionIndex: number) => {
    const next = { ...(answers[assignmentId] || {}), [questionId]: optionIndex }
    setAnswers(current => ({ ...current, [assignmentId]: next }))
    if (user?.learnerId) await db.meta.put({ key: `learner_quiz_draft_${user.learnerId}_${assignmentId}`, value: next })
  }
  const submitQuiz = async (assignment: LearnerAssignment) => {
    if (!user?.learnerId || !assignment.questions?.length) return
    const currentAnswers = answers[assignment.id] || {}
    if (assignment.questions.some(question => currentAnswers[question.id] === undefined)) {
      setSubmissionMessage(t('learnerHome.answerAll'))
      return
    }
    const draftKey = `learner_quiz_draft_${user.learnerId}_${assignment.id}`
    const submissionKey = `learner_quiz_submission_${user.learnerId}_${assignment.id}`
    await db.meta.put({ key: draftKey, value: currentAnswers })
    if (!isOnline || !session?.token) {
      await db.meta.put({ key: submissionKey, value: currentAnswers })
      setSubmissionMessage(t('learnerHome.savedOffline'))
      return
    }
    try {
      const response = await fetch(`/api/assignments/${assignment.id}/submit`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.token}` },
        body: JSON.stringify({ answers: currentAnswers })
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.detail || t('learnerHome.submitError'))
      await db.meta.delete(submissionKey)
      await db.meta.delete(draftKey)
      setSubmissionMessage(t('learnerHome.scoreResult', { score: result.score, total: result.totalQuestions }))
      const refreshed = await fetch('/api/learner/home', { headers: { Authorization: `Bearer ${session.token}` } })
      if (refreshed.ok) { const data = await refreshed.json() as LearnerHomeData; await db.meta.put({ key: `learner_home_${user.learnerId}`, value: data }); setHome(data) }
    } catch (cause) {
      setSubmissionMessage(cause instanceof Error ? cause.message : t('learnerHome.savedOffline'))
    }
  }

  const setLanguage = (language: 'en' | 'kn') => { void i18n.changeLanguage(language) }
  const speak = (text: string) => {
    if (!('speechSynthesis' in window)) return
    window.speechSynthesis.cancel()
    const utterance = new SpeechSynthesisUtterance(text)
    utterance.lang = i18n.language.startsWith('kn') ? 'kn-IN' : 'en-IN'
    window.speechSynthesis.speak(utterance)
  }
  const handleLogout = async () => {
    try { await logout() } catch { setError('auth.logoutFailed') }
  }

  const level = Math.max(0, Math.min(4, home?.learner.currentLevel ?? 0))
  const contentLanguage = i18n.language.startsWith('kn') ? 'kn' : 'en'
  const topics = curriculum.map(lesson => ({
    label: t(`learnerHome.topic${lesson.level}`),
    objective: lesson.content[contentLanguage].objective,
    example: lesson.content[contentLanguage].examples[0],
    level: lesson.level
  }))
  const formatSessionDate = (value: string) => new Intl.DateTimeFormat(
    i18n.language.startsWith('kn') ? 'kn-IN' : 'en-IN',
    { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Kolkata' }
  ).format(new Date(`${value}T00:00:00Z`))
  const formatAssignmentDate = (value: string) => new Intl.DateTimeFormat(
    i18n.language.startsWith('kn') ? 'kn-IN' : 'en-IN',
    { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' }
  ).format(new Date(value))

  return (
    <main className="min-h-screen bg-amber-50 px-4 py-5 sm:px-6 sm:py-8 text-slate-900">
      <div className="mx-auto max-w-3xl space-y-5">
        <header className="flex items-center justify-between gap-3">
          <div className="flex rounded-xl border border-amber-200 bg-white p-1" aria-label={t('common.language')}>
            {(['en', 'kn'] as const).map(language => (
              <button key={language} type="button" onClick={() => setLanguage(language)}
                aria-pressed={i18n.language.startsWith(language)}
                className={`min-h-11 rounded-lg px-4 text-base font-bold ${i18n.language.startsWith(language) ? 'bg-teal-800 text-white' : 'text-slate-700'}`}>
                {t(`learnerHome.${language === 'en' ? 'english' : 'kannada'}`)}
              </button>
            ))}
          </div>
          <button type="button" onClick={handleLogout} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-300 bg-white px-3 text-base font-bold text-slate-700">
            <LogOut className="h-5 w-5" /> {t('learnerHome.logout')}
          </button>
        </header>

        {!isOnline && <div className="flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-100 p-3 text-lg font-semibold text-amber-950"><WifiOff className="h-5 w-5" />{t('learnerHome.noInternet')}</div>}
        {error && <div role="alert" className="rounded-xl border border-rose-200 bg-white p-4 text-lg font-semibold text-rose-800">{t(error, { defaultValue: error })}</div>}
        {loading && <p className="p-8 text-center text-xl font-semibold">{t('learnerHome.loading')}</p>}

        {home && !loading && <>
          <nav aria-label={t('learnerHome.sections')} className="grid grid-cols-2 gap-2 rounded-2xl border border-amber-200 bg-white p-2">
            <button type="button" aria-current={activeTab === 'home' ? 'page' : undefined} onClick={() => setActiveTab('home')} className={`flex min-h-12 items-center justify-center gap-2 rounded-xl px-3 text-lg font-bold ${activeTab === 'home' ? 'bg-teal-800 text-white' : 'text-slate-700'}`}>
              <BookOpen className="h-5 w-5" />{t('learnerHome.homeTab')}
            </button>
            <button type="button" aria-current={activeTab === 'assignments' ? 'page' : undefined} onClick={() => setActiveTab('assignments')} className={`flex min-h-12 items-center justify-center gap-2 rounded-xl px-3 text-lg font-bold ${activeTab === 'assignments' ? 'bg-teal-800 text-white' : 'text-slate-700'}`}>
              <ClipboardList className="h-5 w-5" />{t('learnerHome.assignmentTab')}
            </button>
          </nav>

          {activeTab === 'home' && <>
          <section className="rounded-3xl bg-teal-800 p-6 text-white shadow-sm sm:p-8">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-lg font-medium text-teal-100">{t('learnerHome.welcome', { name: home.learner.name })}</p>
                <h1 className="mt-2 text-3xl font-extrabold leading-tight sm:text-4xl">{t('learnerHome.subtitle')}</h1>
              </div>
              <BookOpen className="h-10 w-10 shrink-0 text-amber-200" />
            </div>
            <div className="mt-6 inline-flex rounded-2xl bg-white/15 px-4 py-3 text-xl font-bold">
              {t('learnerHome.level')}: {t('learnerHome.levelName', { level })}
            </div>
          </section>

          <section className="rounded-2xl border border-amber-200 bg-white p-5 sm:p-6">
            <h2 className="text-2xl font-extrabold">{t('learnerHome.batch')}</h2>
            <p className="mt-2 text-xl font-semibold">{home.batch.name}</p>
            <p className="text-lg text-slate-600">{home.learner.village}</p>
            {home.batch.scheduleDescription && <p className="mt-1 text-base text-slate-600">{home.batch.scheduleDescription}</p>}
          </section>

          <section className="rounded-2xl border border-amber-200 bg-white p-5 sm:p-6">
            <h2 className="text-2xl font-extrabold">{t('learnerHome.upcoming')}</h2>
            {home.upcomingSessions.length ? <ul className="mt-3 space-y-3">
              {home.upcomingSessions.map(item => <li key={item.date} className="flex items-start gap-3 rounded-xl bg-amber-50 p-4 text-lg">
                <CalendarDays className="mt-1 h-6 w-6 shrink-0 text-teal-800" />
                <div><p className="font-bold">{formatSessionDate(item.date)}</p><p className="text-slate-700">{item.startTime} – {item.endTime}</p></div>
              </li>)}
            </ul> : <p className="mt-3 text-lg text-slate-600">{t('learnerHome.noUpcoming')}</p>}
          </section>

          <section className="rounded-2xl border border-amber-200 bg-white p-5 sm:p-6">
            <h2 className="text-2xl font-extrabold">{t('learnerHome.topics')}</h2>
            <ul className="mt-3 grid gap-3 sm:grid-cols-2">
              {topics.map(topic => <li key={topic.level} className={`rounded-xl p-4 ${topic.level === level ? 'bg-teal-100 text-teal-950 ring-2 ring-teal-700' : 'bg-slate-50 text-slate-800'}`}>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-lg font-bold">{topic.label}</span>
                  <button type="button" onClick={() => speak(`${topic.label}. ${topic.objective}. ${topic.example}`)} aria-label={`${t('learnerHome.speak')}: ${topic.label}`} className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-white text-teal-800 shadow-sm"><Volume2 className="h-6 w-6" /></button>
                </div>
                <p className="mt-2 text-base font-medium">{topic.objective}</p>
                <p className="mt-1 text-base text-slate-700">{topic.example}</p>
              </li>)}
            </ul>
          </section>
          </>}

          {activeTab === 'assignments' && <section className="rounded-2xl border border-amber-200 bg-white p-5 sm:p-6">
            <h1 className="text-2xl font-extrabold">{t('learnerHome.assignmentsTitle')}</h1>
            {submissionMessage && <p role="status" className="mt-3 rounded-xl bg-teal-50 p-3 font-semibold text-teal-900">{submissionMessage}</p>}
            {(home.assignments || []).length === 0 ? (
              <p className="mt-4 rounded-xl bg-amber-50 p-4 text-lg text-slate-700">{t('learnerHome.noAssignments')}</p>
            ) : (
              <ul className="mt-4 space-y-4">
                {(home.assignments || []).map(assignment => {
                  const total = Math.max(0, assignment.totalQuestions)
                  const localAnswers = answers[assignment.id] || {}
                  const completed = total ? Math.min(total, Math.max(assignment.completedQuestions, Object.keys(localAnswers).length)) : 0
                  const completedPercent = total ? Math.round(completed * 100 / total) : 0
                  const remainingPercent = 100 - completedPercent
                  const isCompleted = assignment.status === 'completed'
                  const isOverdue = !isCompleted && new Date(assignment.deadline).getTime() < Date.now()
                  const status = isOverdue ? 'overdue' : completed > 0 && assignment.status === 'assigned' ? 'in_progress' : assignment.status
                  const showProgress = !isCompleted && (assignment.status === 'in_progress' || completed > 0)
                  return <li key={assignment.id} className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <h2 className="text-xl font-extrabold">{assignment.title}</h2>
                      <span className={`rounded-full px-3 py-1 text-sm font-bold ${isCompleted ? 'bg-emerald-100 text-emerald-900' : isOverdue ? 'bg-rose-100 text-rose-900' : status === 'in_progress' ? 'bg-amber-100 text-amber-950' : 'bg-slate-100 text-slate-800'}`}>
                        {t(`learnerHome.assignmentStatus.${status}`)}
                      </span>
                    </div>
                    <dl className="mt-4 grid gap-3 text-base sm:grid-cols-2">
                      <div><dt className="font-semibold text-slate-600">{t('learnerHome.assignedOn')}</dt><dd className="font-bold">{formatAssignmentDate(assignment.assignedAt)}</dd></div>
                      <div><dt className="font-semibold text-slate-600">{t('learnerHome.deadline')}</dt><dd className="font-bold">{formatAssignmentDate(assignment.deadline)}</dd></div>
                    </dl>
                    {showProgress && <div className="mt-5">
                      <div className="mb-2 flex items-center justify-between gap-3 text-base font-bold">
                        <span>{t('learnerHome.remaining', { percent: remainingPercent })}</span>
                        <span>{t('learnerHome.questionsProgress', { completed, total })}</span>
                      </div>
                      <div role="progressbar" aria-label={t('learnerHome.assignmentProgress')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={completedPercent} aria-valuetext={t('learnerHome.remaining', { percent: remainingPercent })} className="h-4 overflow-hidden rounded-full bg-slate-200">
                        <div className="h-full rounded-full bg-teal-700 transition-all" style={{ width: `${completedPercent}%` }} />
                      </div>
                    </div>}
                    {isCompleted && assignment.score !== null && assignment.score !== undefined && <p className="mt-3 font-bold">{t('learnerHome.scoreResult', { score: assignment.score, total })}</p>}
                    {assignment.questions?.length && !isCompleted && <div className="mt-4">
                      <button type="button" onClick={() => setOpenAssignment(openAssignment === assignment.id ? null : assignment.id)} className="min-h-11 rounded-xl bg-teal-800 px-4 py-2 font-bold text-white">{openAssignment === assignment.id ? t('learnerHome.hideQuiz') : t('learnerHome.startQuiz')}</button>
                      {openAssignment === assignment.id && <div className="mt-4 space-y-4">{assignment.questions.map((question, questionIndex) => <fieldset key={question.id} className="rounded-xl border border-slate-200 p-4"><legend className="px-1 font-bold">{questionIndex + 1}. {question.prompt}</legend><div className="mt-2 grid gap-2">{question.options.map((option, optionIndex) => <label key={optionIndex} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg bg-slate-50 p-3"><input type="radio" name={`${assignment.id}-${question.id}`} checked={answers[assignment.id]?.[question.id] === optionIndex} onChange={() => void chooseAnswer(assignment.id, question.id, optionIndex)} className="h-5 w-5 accent-teal-800" /><span className="text-lg">{option}</span></label>)}</div></fieldset>)}<button type="button" onClick={() => void submitQuiz(assignment)} className="min-h-12 rounded-xl bg-amber-500 px-5 font-extrabold text-slate-950">{isOnline ? t('learnerHome.submitQuiz') : t('learnerHome.saveForSync')}</button></div>}
                    </div>}
                  </li>
                })}
              </ul>
            )}
          </section>}
        </>}
      </div>
    </main>
  )
}
