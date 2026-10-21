import React, { useEffect, useState, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { v4 as uuidv4 } from 'uuid'
import {
  AlertTriangle,
  Phone,
  MessageCircle,
  Home,
  CheckCircle2,
  PlusCircle,
  X,
  History,
  ShieldAlert,
  Users
} from 'lucide-react'
import { db } from '../db/db'
import { useAuth } from '../context/AuthContext'
import { syncManager } from '../services/syncManager'
import { evaluateDropoutRisk } from '../services/dropoutRisk'
import type { Learner, Batch, AttendanceEvent, OutreachLog, DropoutRiskAssessment } from '../types'

export const OutreachPage: React.FC = () => {
  const { t } = useTranslation()
  const { user } = useAuth()

  const [learners, setLearners] = useState<Learner[]>([])
  const [batches, setBatches] = useState<Batch[]>([])
  const [attendanceEvents, setAttendanceEvents] = useState<AttendanceEvent[]>([])
  const [outreachLogs, setOutreachLogs] = useState<OutreachLog[]>([])
  const [activeTab, setActiveTab] = useState<'atRisk' | 'all'>('atRisk')

  // Log Outreach Modal state
  const [modalOpen, setModalOpen] = useState(false)
  const [targetLearner, setTargetLearner] = useState<Learner | null>(null)
  const [targetRisk, setTargetRisk] = useState<DropoutRiskAssessment | null>(null)
  const [contactMethod, setContactMethod] = useState<'call' | 'whatsapp' | 'home_visit'>('call')
  const [reason, setReason] = useState('')
  const [notes, setNotes] = useState('')
  const [outcome, setOutcome] = useState<'resolved' | 'pending' | 'escalated'>('resolved')
  const [saving, setSaving] = useState(false)
  const [saveSuccess, setSaveSuccess] = useState(false)

  const loadData = async () => {
    const [lList, bList, aList, oList] = await Promise.all([
      db.learners.filter(l => !l.deleted).toArray(),
      db.batches.filter(b => !b.deleted).toArray(),
      db.attendanceEvents.filter(a => !a.deleted).toArray(),
      db.outreachLogs.filter(o => !o.deleted).toArray()
    ])
    setLearners(lList)
    setBatches(bList)
    setAttendanceEvents(aList)
    setOutreachLogs(oList)
  }

  useEffect(() => {
    loadData()
  }, [])

  // Compute risk assessments per learner
  const evaluatedLearners = useMemo(() => {
    const sessionDatesByBatch = new Map<string, string[]>()
    for (const ev of attendanceEvents) {
      const dates = sessionDatesByBatch.get(ev.batchId) || []
      if (!dates.includes(ev.date)) {
        dates.push(ev.date)
        sessionDatesByBatch.set(ev.batchId, dates)
      }
    }

    return learners.map(learner => {
      const learnerEvents = attendanceEvents.filter(e => e.learnerId === learner.id)
      const batchDates = sessionDatesByBatch.get(learner.batchId) || []
      const risk = evaluateDropoutRisk(learner, learnerEvents, batchDates)
      const batch = batches.find(b => b.id === learner.batchId)
      return { learner, risk, batch }
    })
  }, [learners, attendanceEvents, batches])

  const atRiskLearners = useMemo(() => {
    return evaluatedLearners.filter(item => item.risk.isAtRisk)
  }, [evaluatedLearners])

  const openLogModal = (item: { learner: Learner; risk: DropoutRiskAssessment }) => {
    setTargetLearner(item.learner)
    setTargetRisk(item.risk)
    setContactMethod('call')
    setReason(item.risk.reasons.map(r => t(r)).join('; '))
    setNotes('')
    setOutcome('resolved')
    setModalOpen(true)
  }

  const handleSaveOutreach = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!targetLearner) return

    setSaving(true)
    const deviceId = await db.getDeviceId()
    const nowIso = new Date().toISOString()
    const loggedBy = user?.fullName || 'Volunteer'

    const log: OutreachLog = {
      id: uuidv4(),
      learnerId: targetLearner.id,
      contactMethod,
      reason: reason.trim() || 'Dropout risk check',
      notes: notes.trim(),
      outcome,
      loggedBy,
      createdAt: nowIso,
      updatedAt: nowIso,
      deviceId,
      deleted: false,
      syncStatus: 'pending'
    }

    await db.outreachLogs.add(log)
    await db.queueOutbox('outreachLog', log.id, 'create', log)

    await loadData()
    setSaving(false)
    setModalOpen(false)
    setSaveSuccess(true)

    if (navigator.onLine) {
      syncManager.syncNow()
    }

    setTimeout(() => setSaveSuccess(false), 4000)
  }

  const getWhatsAppLink = (phone?: string, name?: string) => {
    if (!phone) return '#'
    const cleanPhone = phone.replace(/[^0-9]/g, '')
    const msg = encodeURIComponent(
      `Namaste ${name || ''}, we missed you in our Adult Literacy class. Are you doing well? Please let us know if you can join our next session!`
    )
    return `https://wa.me/${cleanPhone}?text=${msg}`
  }

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div>
        <h2 className="text-xl sm:text-2xl font-bold text-slate-900">
          {t('dropout.title')}
        </h2>
        <p className="text-xs sm:text-sm text-slate-500">
          {t('dropout.subtitle')}
        </p>
      </div>

      {saveSuccess && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm font-semibold flex items-center gap-2">
          <CheckCircle2 className="w-5 h-5 text-emerald-600" />
          <span>Outreach record logged successfully in local database!</span>
        </div>
      )}

      {/* Tabs */}
      <div className="flex gap-2 border-b border-slate-200 pb-2">
        <button
          type="button"
          onClick={() => setActiveTab('atRisk')}
          className={`touch-target px-4 py-2 text-sm font-bold rounded-xl transition-all flex items-center gap-2 cursor-pointer ${
            activeTab === 'atRisk'
              ? 'bg-amber-500 text-white shadow-xs'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <AlertTriangle className="w-4 h-4" />
          <span>{t('dropout.atRiskTab', { count: atRiskLearners.length })}</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('all')}
          className={`touch-target px-4 py-2 text-sm font-bold rounded-xl transition-all flex items-center gap-2 cursor-pointer ${
            activeTab === 'all'
              ? 'bg-teal-700 text-white shadow-xs'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <Users className="w-4 h-4" />
          <span>{t('dropout.allLearnersTab', { count: evaluatedLearners.length })}</span>
        </button>
      </div>

      {/* Roster Cards */}
      {activeTab === 'atRisk' && atRiskLearners.length === 0 ? (
        <div className="bg-white rounded-3xl border border-dashed border-emerald-300 p-8 text-center space-y-2">
          <CheckCircle2 className="w-12 h-12 text-emerald-500 mx-auto" />
          <h3 className="text-base font-bold text-emerald-900">All Learners Active</h3>
          <p className="text-xs sm:text-sm text-emerald-700 font-medium">
            {t('dropout.emptyAtRisk')}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {(activeTab === 'atRisk' ? atRiskLearners : evaluatedLearners).map(item => {
            const { learner, risk, batch } = item
            const learnerLogs = outreachLogs.filter(o => o.learnerId === learner.id)

            return (
              <div
                key={learner.id}
                className={`bg-white rounded-3xl border p-5 shadow-xs transition-all flex flex-col justify-between ${
                  risk.isAtRisk ? 'border-amber-300 bg-amber-50/15' : 'border-slate-200'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-3 mb-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="font-bold text-slate-900 text-lg">
                          {learner.name}
                        </h3>
                        {risk.isAtRisk ? (
                          <span className="px-2.5 py-0.5 rounded-full text-xs font-black bg-amber-500 text-white">
                            {t(`dropout.riskLevel${risk.riskLevel.charAt(0).toUpperCase() + risk.riskLevel.slice(1)}`)}
                          </span>
                        ) : (
                          <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800">
                            Active
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {learner.age} yrs • {learner.village} • {batch?.name || 'Batch'}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => openLogModal(item)}
                      className="touch-target px-3 py-1.5 bg-teal-50 hover:bg-teal-100 text-teal-800 font-bold text-xs rounded-xl border border-teal-200 flex items-center gap-1.5 transition-all cursor-pointer shrink-0"
                    >
                      <PlusCircle className="w-4 h-4 text-teal-700" />
                      <span>{t('dropout.logOutreach')}</span>
                    </button>
                  </div>

                  {/* Triggered Reasons */}
                  {risk.reasons.length > 0 && (
                    <div className="my-3 p-3 bg-amber-50 rounded-2xl border border-amber-200 text-xs text-amber-900 space-y-1">
                      <div className="font-bold flex items-center gap-1.5 text-amber-800">
                        <ShieldAlert className="w-3.5 h-3.5 text-amber-600" />
                        <span>Flags Detected:</span>
                      </div>
                      {risk.reasons.map((r, i) => (
                        <div key={i} className="pl-5 list-disc font-medium">
                          • {t(r)}
                        </div>
                      ))}
                    </div>
                  )}

                  {/* On-device metrics display */}
                  <div className="grid grid-cols-3 gap-2 my-3 text-center">
                    <div className="p-2 bg-slate-50 rounded-xl border border-slate-200">
                      <span className="text-[10px] uppercase font-bold text-slate-400 block">Consecutive</span>
                      <span className="text-base font-extrabold text-slate-800">
                        {risk.metrics.consecutiveAbsences} abs
                      </span>
                    </div>
                    <div className="p-2 bg-slate-50 rounded-xl border border-slate-200">
                      <span className="text-[10px] uppercase font-bold text-slate-400 block">14d Rate</span>
                      <span className="text-base font-extrabold text-slate-800">
                        {risk.metrics.last14DaysRate}%
                      </span>
                    </div>
                    <div className="p-2 bg-slate-50 rounded-xl border border-slate-200">
                      <span className="text-[10px] uppercase font-bold text-slate-400 block">Days Absent</span>
                      <span className="text-base font-extrabold text-slate-800">
                        {risk.metrics.daysSinceLastAttendance}d
                      </span>
                    </div>
                  </div>
                </div>

                {/* Action buttons & Outreach History */}
                <div className="mt-2 pt-3 border-t border-slate-100 space-y-3">
                  <div className="flex flex-wrap gap-2">
                    {learner.phone ? (
                      <>
                        <a
                          href={`tel:${learner.phone}`}
                          className="touch-target flex-1 px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl flex items-center justify-center gap-1.5 transition-all shadow-xs"
                        >
                          <Phone className="w-3.5 h-3.5" />
                          <span>{t('dropout.call')}</span>
                        </a>
                        <a
                          href={getWhatsAppLink(learner.phone, learner.name)}
                          target="_blank"
                          rel="noreferrer"
                          className="touch-target flex-1 px-3 py-2 bg-teal-700 hover:bg-teal-800 text-white font-bold text-xs rounded-xl flex items-center justify-center gap-1.5 transition-all shadow-xs"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          <span>{t('dropout.whatsapp')}</span>
                        </a>
                      </>
                    ) : (
                      <span className="text-xs text-slate-400 italic py-2">
                        No phone number registered
                      </span>
                    )}
                  </div>

                  {/* Outreach History Snippet */}
                  {learnerLogs.length > 0 && (
                    <div className="text-[11px] text-slate-600 bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                      <div className="font-bold text-slate-700 flex items-center gap-1 mb-1">
                        <History className="w-3 h-3 text-slate-400" />
                        <span>Latest Outreach:</span>
                      </div>
                      <p className="line-clamp-2 italic">
                        "{learnerLogs[learnerLogs.length - 1].notes || 'Contacted'}" ({learnerLogs[learnerLogs.length - 1].outcome})
                      </p>
                    </div>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* Log Outreach Modal */}
      {modalOpen && targetLearner && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-md rounded-3xl p-6 shadow-2xl border border-slate-100">
            <div className="flex items-center justify-between mb-4 pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-lg font-bold text-slate-900">
                  {t('dropout.logOutreach')}
                </h3>
                <p className="text-xs text-slate-500">
                  Learner: {targetLearner.name} ({targetLearner.village} • {targetRisk?.riskLevel.toUpperCase()} RISK)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="touch-target p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-xl"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveOutreach} className="space-y-4">
              {/* Contact Method */}
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                  {t('dropout.contactMethod')}
                </label>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setContactMethod('call')}
                    className={`touch-target py-2 px-2 text-xs font-bold rounded-xl border transition-all flex items-center justify-center gap-1.5 ${
                      contactMethod === 'call'
                        ? 'bg-teal-700 text-white border-teal-700 shadow-xs'
                        : 'bg-slate-50 text-slate-700 border-slate-200'
                    }`}
                  >
                    <Phone className="w-3.5 h-3.5" />
                    <span>{t('dropout.call')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setContactMethod('whatsapp')}
                    className={`touch-target py-2 px-2 text-xs font-bold rounded-xl border transition-all flex items-center justify-center gap-1.5 ${
                      contactMethod === 'whatsapp'
                        ? 'bg-teal-700 text-white border-teal-700 shadow-xs'
                        : 'bg-slate-50 text-slate-700 border-slate-200'
                    }`}
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    <span>{t('dropout.whatsapp')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setContactMethod('home_visit')}
                    className={`touch-target py-2 px-2 text-xs font-bold rounded-xl border transition-all flex items-center justify-center gap-1.5 ${
                      contactMethod === 'home_visit'
                        ? 'bg-teal-700 text-white border-teal-700 shadow-xs'
                        : 'bg-slate-50 text-slate-700 border-slate-200'
                    }`}
                  >
                    <Home className="w-3.5 h-3.5" />
                    <span>{t('dropout.homeVisit')}</span>
                  </button>
                </div>
              </div>

              {/* Reason */}
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                  {t('dropout.reason')}
                </label>
                <input
                  type="text"
                  required
                  value={reason}
                  onChange={e => setReason(e.target.value)}
                  placeholder="e.g., Absent 3 consecutive sessions"
                  className="w-full px-3.5 py-2.5 min-h-[48px] rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
                />
              </div>

              {/* Outcome */}
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                  {t('dropout.outcome')}
                </label>
                <select
                  value={outcome}
                  onChange={e => setOutcome(e.target.value as any)}
                  className="touch-target w-full px-3 py-2.5 min-h-[48px] rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-teal-600 focus:border-teal-600 bg-white"
                >
                  <option value="resolved">{t('dropout.resolved')}</option>
                  <option value="pending">{t('dropout.pending')}</option>
                  <option value="escalated">{t('dropout.escalated')}</option>
                </select>
              </div>

              {/* Volunteer Notes */}
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                  {t('dropout.notes')}
                </label>
                <textarea
                  rows={3}
                  value={notes}
                  onChange={e => setNotes(e.target.value)}
                  placeholder="Notes from interaction (e.g. Learner was unwell, assured they will resume on Monday)..."
                  className="w-full p-3 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
                />
              </div>

              <div className="pt-3 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="touch-target px-4 py-2.5 rounded-xl border border-slate-300 text-slate-700 text-sm font-semibold hover:bg-slate-100"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="touch-target px-5 py-2.5 bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white font-bold text-sm rounded-xl shadow-xs flex items-center gap-1.5"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{t('dropout.saveOutreach')}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
