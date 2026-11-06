import React, { useEffect, useState, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { v4 as uuidv4 } from 'uuid'
import {
  Calendar,
  Save,
  CheckCircle2,
  TrendingUp,
  History,
  Sparkles
} from 'lucide-react'
import { db } from '../db/db'
import { useAuth } from '../context/AuthContext'
import { syncManager } from '../services/syncManager'
import type { Learner, Assessment, LiteracyLevel } from '../types'

export const AssessmentsPage: React.FC = () => {
  const { t } = useTranslation()
  const { user } = useAuth()

  const [learners, setLearners] = useState<Learner[]>([])
  const [selectedLearnerId, setSelectedLearnerId] = useState<string>('')
  const [assessmentDate, setAssessmentDate] = useState<string>(() => new Date().toISOString().slice(0, 10))

  // 5 core skills scores (0 - 10)
  const [letterScore, setLetterScore] = useState(5)
  const [wordScore, setWordScore] = useState(4)
  const [sentenceScore, setSentenceScore] = useState(3)
  const [writingScore, setWritingScore] = useState(3)
  const [numeracyScore, setNumeracyScore] = useState(4)
  const [notes, setNotes] = useState('')

  const [saving, setSaving] = useState(false)
  const [history, setHistory] = useState<Assessment[]>([])
  const [unlockedMilestone, setUnlockedMilestone] = useState<string | null>(null)
  const [saveSuccess, setSaveSuccess] = useState(false)

  // Load all learners
  useEffect(() => {
    db.learners.filter(l => !l.deleted).toArray().then(list => {
      setLearners(list)
      if (list.length > 0 && !selectedLearnerId) {
        setSelectedLearnerId(list[0].id)
      }
    })
  }, [])

  // Selected learner
  const selectedLearner = useMemo(() => {
    return learners.find(l => l.id === selectedLearnerId) || null
  }, [learners, selectedLearnerId])

  // Load assessment history for selected learner
  const loadHistory = async () => {
    if (!selectedLearnerId) return
    const list = await db.assessments
      .where('learnerId')
      .equals(selectedLearnerId)
      .and(a => !a.deleted)
      .toArray()
    list.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
    setHistory(list)
  }

  useEffect(() => {
    loadHistory()
    setUnlockedMilestone(null)
    setSaveSuccess(false)
  }, [selectedLearnerId])

  // Compute total and recommended level
  const totalScore = letterScore + wordScore + sentenceScore + writingScore + numeracyScore

  const computedLevel = useMemo((): LiteracyLevel => {
    if (totalScore <= 10) return 0
    if (totalScore <= 20) return 1
    if (totalScore <= 30) return 2
    if (totalScore <= 40) return 3
    return 4
  }, [totalScore])

  const handleSaveAssessment = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectedLearner) return

    setSaving(true)
    const deviceId = await db.getDeviceId()
    const nowIso = new Date().toISOString()
    const assessedBy = user?.fullName || 'Volunteer'

    const levelAdvanced = computedLevel > selectedLearner.currentLevel
    const milestoneName = levelAdvanced
      ? `Level ${computedLevel} Mastery`
      : undefined

    const assessment: Assessment = {
      id: uuidv4(),
      learnerId: selectedLearner.id,
      batchId: selectedLearner.batchId,
      assessedBy,
      date: assessmentDate,
      letterScore,
      wordScore,
      sentenceScore,
      writingScore,
      numeracyScore,
      totalScore,
      computedLevel,
      milestoneUnlocked: milestoneName,
      notes: notes.trim() || undefined,
      createdAt: nowIso,
      updatedAt: nowIso,
      deviceId,
      deleted: false,
      syncStatus: 'pending'
    }

    // If level advanced, update learner currentLevel with field timestamp
    let updatedLearner: Learner | null = null
    if (levelAdvanced) {
      const updatedTimestamps = {
        ...(selectedLearner.fieldTimestamps || {}),
        currentLevel: nowIso
      }
      updatedLearner = {
        ...selectedLearner,
        currentLevel: computedLevel,
        updatedAt: nowIso,
        syncStatus: 'pending',
        fieldTimestamps: updatedTimestamps
      }
    }

    await db.transaction('rw', db.assessments, db.learners, db.outbox, async () => {
      await db.assessments.add(assessment)
      await db.outbox.add(db.createOutboxItem('assessment', assessment.id, 'create', assessment))
      if (updatedLearner) {
        await db.learners.put(updatedLearner)
        await db.outbox.add(db.createOutboxItem('learner', updatedLearner.id, 'update', updatedLearner))
      }
    })

    if (updatedLearner) {
      setLearners(prev => prev.map(l => l.id === updatedLearner?.id ? updatedLearner : l))
      setUnlockedMilestone(milestoneName || 'New Milestone')
    }

    await loadHistory()
    setSaving(false)
    setSaveSuccess(true)

    if (navigator.onLine) {
      syncManager.syncNow()
    }
  }

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div>
        <h2 className="text-xl sm:text-2xl font-bold text-slate-900">
          {t('assessments.title')}
        </h2>
        <p className="text-xs sm:text-sm text-slate-500">
          {t('assessments.subtitle')}
        </p>
      </div>

      {/* Learner Picker Bar */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex flex-wrap gap-4 items-center justify-between">
        <div className="flex-1 min-w-[240px]">
          <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1">
            {t('assessments.selectLearner')}
          </label>
          <select
            value={selectedLearnerId}
            onChange={e => setSelectedLearnerId(e.target.value)}
            className="touch-target w-full px-3 py-2 text-sm font-semibold rounded-xl border border-slate-300 bg-slate-50 text-slate-900 focus:bg-white"
          >
            {learners.map(l => (
              <option key={l.id} value={l.id}>
                {l.name} ({l.village} • Level {l.currentLevel})
              </option>
            ))}
          </select>
        </div>

        <div className="min-w-[160px]">
          <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1">
            {t('assessments.assessmentDate')}
          </label>
          <div className="relative">
            <Calendar className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
            <input
              type="date"
              value={assessmentDate}
              onChange={e => setAssessmentDate(e.target.value)}
              className="w-full pl-9 pr-3 py-2 text-sm rounded-xl border border-slate-300 bg-slate-50 text-slate-900 font-semibold focus:bg-white"
            />
          </div>
        </div>
      </div>

      {/* Milestone Celebration Banner */}
      {unlockedMilestone && (
        <div className="p-5 rounded-3xl bg-gradient-to-r from-amber-500 to-amber-600 text-white shadow-xl flex items-center gap-4 animate-in zoom-in-95 duration-200">
          <div className="w-12 h-12 rounded-2xl bg-white/20 flex items-center justify-center shrink-0">
            <Sparkles className="w-7 h-7 text-yellow-200 animate-pulse" />
          </div>
          <div>
            <h3 className="text-lg font-extrabold flex items-center gap-2">
              <span>{t('assessments.milestoneAchieved')}</span>
              <span className="px-2.5 py-0.5 rounded-full bg-white text-amber-900 text-xs font-bold">
                Level {computedLevel}
              </span>
            </h3>
            <p className="text-xs text-amber-100 mt-0.5">
              Congratulations to {selectedLearner?.name}! Level advancement recorded in local database.
            </p>
          </div>
        </div>
      )}

      {/* Assessment Form & Current Status Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left 2 Cols: Assessment Form */}
        <div className="lg:col-span-2 bg-white rounded-3xl border border-slate-200 p-6 shadow-xs space-y-6">
          <h3 className="font-bold text-slate-900 text-lg flex items-center gap-2">
            <TrendingUp className="w-5 h-5 text-teal-700" />
            <span>Score Literacy Skills (0 to 10 each)</span>
          </h3>

          <form onSubmit={handleSaveAssessment} className="space-y-5">
            {/* 1. Letter Recognition */}
            <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-200">
              <div className="flex justify-between items-center mb-1.5">
                <label className="text-sm font-bold text-slate-800">
                  {t('assessments.letterScore')}
                </label>
                <span className="px-2.5 py-1 rounded-lg bg-teal-700 text-white font-extrabold text-sm">
                  {letterScore} / 10
                </span>
              </div>
              <input
                type="range"
                min="0"
                max="10"
                value={letterScore}
                onChange={e => setLetterScore(Number(e.target.value))}
                className="w-full accent-teal-700 cursor-pointer h-2 bg-slate-200 rounded-lg"
              />
            </div>

            {/* 2. Word Reading */}
            <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-200">
              <div className="flex justify-between items-center mb-1.5">
                <label className="text-sm font-bold text-slate-800">
                  {t('assessments.wordScore')}
                </label>
                <span className="px-2.5 py-1 rounded-lg bg-teal-700 text-white font-extrabold text-sm">
                  {wordScore} / 10
                </span>
              </div>
              <input
                type="range"
                min="0"
                max="10"
                value={wordScore}
                onChange={e => setWordScore(Number(e.target.value))}
                className="w-full accent-teal-700 cursor-pointer h-2 bg-slate-200 rounded-lg"
              />
            </div>

            {/* 3. Sentence Reading */}
            <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-200">
              <div className="flex justify-between items-center mb-1.5">
                <label className="text-sm font-bold text-slate-800">
                  {t('assessments.sentenceScore')}
                </label>
                <span className="px-2.5 py-1 rounded-lg bg-teal-700 text-white font-extrabold text-sm">
                  {sentenceScore} / 10
                </span>
              </div>
              <input
                type="range"
                min="0"
                max="10"
                value={sentenceScore}
                onChange={e => setSentenceScore(Number(e.target.value))}
                className="w-full accent-teal-700 cursor-pointer h-2 bg-slate-200 rounded-lg"
              />
            </div>

            {/* 4. Basic Writing */}
            <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-200">
              <div className="flex justify-between items-center mb-1.5">
                <label className="text-sm font-bold text-slate-800">
                  {t('assessments.writingScore')}
                </label>
                <span className="px-2.5 py-1 rounded-lg bg-teal-700 text-white font-extrabold text-sm">
                  {writingScore} / 10
                </span>
              </div>
              <input
                type="range"
                min="0"
                max="10"
                value={writingScore}
                onChange={e => setWritingScore(Number(e.target.value))}
                className="w-full accent-teal-700 cursor-pointer h-2 bg-slate-200 rounded-lg"
              />
            </div>

            {/* 5. Basic Numeracy */}
            <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-200">
              <div className="flex justify-between items-center mb-1.5">
                <label className="text-sm font-bold text-slate-800">
                  {t('assessments.numeracyScore')}
                </label>
                <span className="px-2.5 py-1 rounded-lg bg-teal-700 text-white font-extrabold text-sm">
                  {numeracyScore} / 10
                </span>
              </div>
              <input
                type="range"
                min="0"
                max="10"
                value={numeracyScore}
                onChange={e => setNumeracyScore(Number(e.target.value))}
                className="w-full accent-teal-700 cursor-pointer h-2 bg-slate-200 rounded-lg"
              />
            </div>

            {/* Observer Notes */}
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                {t('assessments.notes')}
              </label>
              <textarea
                rows={2}
                value={notes}
                onChange={e => setNotes(e.target.value)}
                placeholder="Observational notes on confidence, hesitation, or pronunciation..."
                className="w-full p-3 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
              />
            </div>

            {/* Save Button */}
            <div className="pt-2 flex items-center justify-between">
              <div className="text-xs font-semibold text-slate-500">
                Level advancement will unlock badge instantly.
              </div>
              <button
                type="submit"
                disabled={saving || !selectedLearner}
                className="touch-target px-6 py-3 bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white font-bold text-sm rounded-xl shadow-md transition-all flex items-center gap-2 cursor-pointer"
              >
                {saving ? (
                  <span className="animate-spin h-4 w-4 border-2 border-white border-t-transparent rounded-full" />
                ) : (
                  <Save className="w-4 h-4" />
                )}
                <span>{t('assessments.saveAssessment')}</span>
              </button>
            </div>
          </form>

          {saveSuccess && (
            <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm font-semibold flex items-center gap-2">
              <CheckCircle2 className="w-5 h-5 text-emerald-600" />
              <span>{t('assessments.savedSuccess')}</span>
            </div>
          )}
        </div>

        {/* Right Col: Score Summary & Past History */}
        <div className="space-y-6">
          {/* Computed Score Summary Card */}
          <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-xs text-center space-y-4">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Live Score Computation
            </h4>

            <div className="w-24 h-24 rounded-full bg-teal-50 border-4 border-teal-600 flex flex-col items-center justify-center mx-auto shadow-inner">
              <span className="text-2xl font-black text-teal-800 leading-none">
                {totalScore}
              </span>
              <span className="text-[10px] font-bold text-teal-600 mt-1 uppercase">
                / 50 pts
              </span>
            </div>

            <div>
              <p className="text-sm font-bold text-slate-900">
                {t(`learners.level${computedLevel}`)}
              </p>
              <p className="text-xs text-slate-500 mt-0.5">
                Current enrolled level: Level {selectedLearner?.currentLevel ?? 0}
              </p>
            </div>

            {selectedLearner && computedLevel > selectedLearner.currentLevel && (
              <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-bold flex items-center justify-center gap-1.5">
                <Sparkles className="w-4 h-4 text-amber-600" />
                <span>Advance to Level {computedLevel}!</span>
              </div>
            )}
          </div>

          {/* Historical Assessments */}
          <div className="bg-white rounded-3xl border border-slate-200 p-5 shadow-xs space-y-3">
            <h4 className="font-bold text-slate-900 text-sm flex items-center gap-2">
              <History className="w-4 h-4 text-teal-700" />
              <span>{t('assessments.history')} ({history.length})</span>
            </h4>

            {history.length === 0 ? (
              <p className="text-xs text-slate-400 py-3 text-center">
                {t('assessments.noAssessments')}
              </p>
            ) : (
              <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                {history.map(item => (
                  <div
                    key={item.id}
                    className="p-2.5 rounded-xl border border-slate-200 bg-slate-50 text-xs flex items-center justify-between"
                  >
                    <div>
                      <span className="font-bold text-slate-800">{item.date}</span>
                      <p className="text-[11px] text-slate-500">
                        Total: {item.totalScore}/50 • L{item.computedLevel}
                      </p>
                    </div>
                    {item.milestoneUnlocked && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-300">
                        {item.milestoneUnlocked}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
