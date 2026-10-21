import React, { useEffect, useState, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { v4 as uuidv4 } from 'uuid'
import {
  Calendar,
  CheckCircle2,
  XCircle,
  Save,
  CheckCheck,
  ShieldCheck,
  Users
} from 'lucide-react'
import { db } from '../db/db'
import { useAuth } from '../context/AuthContext'
import { syncManager } from '../services/syncManager'
import type { Batch, Learner, AttendanceEvent } from '../types'

export const AttendancePage: React.FC = () => {
  const { t } = useTranslation()
  const { user } = useAuth()

  const [batches, setBatches] = useState<Batch[]>([])
  const [selectedBatchId, setSelectedBatchId] = useState<string>('')
  const [selectedDate, setSelectedDate] = useState<string>(() => new Date().toISOString().slice(0, 10))
  const [learners, setLearners] = useState<Learner[]>([])

  // Local marks state: learnerId -> 'present' | 'absent'
  const [attendanceMarks, setAttendanceMarks] = useState<Record<string, 'present' | 'absent'>>({})
  const [saving, setSaving] = useState(false)
  const [saveSuccess, setSaveSuccess] = useState(false)

  // 1. Load Batches
  useEffect(() => {
    db.batches.filter(b => !b.deleted).toArray().then(bList => {
      setBatches(bList)
      if (bList.length > 0 && !selectedBatchId) {
        setSelectedBatchId(bList[0].id)
      }
    })
  }, [])

  // 2. Load Learners for selected batch & existing events for selected batch + date
  useEffect(() => {
    if (!selectedBatchId) return

    Promise.all([
      db.learners.filter(l => l.batchId === selectedBatchId && !l.deleted).toArray(),
      db.attendanceEvents
        .where('batchId')
        .equals(selectedBatchId)
        .and(ev => ev.date === selectedDate && !ev.deleted)
        .toArray()
    ]).then(([batchLearners, events]) => {
      setLearners(batchLearners)

      // Resolve append-only events: newest timestamp per learner
      const initialMarks: Record<string, 'present' | 'absent'> = {}

      for (const l of batchLearners) {
        // Find latest event for this learner on this date
        const learnerEvents = events.filter(e => e.learnerId === l.id)
        if (learnerEvents.length > 0) {
          learnerEvents.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
          initialMarks[l.id] = learnerEvents[0].status
        } else {
          // Default unrecorded to 'present' so one tap can submit
          initialMarks[l.id] = 'present'
        }
      }

      setAttendanceMarks(initialMarks)
      setSaveSuccess(false)
    })
  }, [selectedBatchId, selectedDate])

  const toggleStatus = (learnerId: string) => {
    setAttendanceMarks(prev => ({
      ...prev,
      [learnerId]: prev[learnerId] === 'present' ? 'absent' : 'present'
    }))
    setSaveSuccess(false)
  }

  const markAll = (status: 'present' | 'absent') => {
    const updated: Record<string, 'present' | 'absent'> = {}
    for (const l of learners) {
      updated[l.id] = status
    }
    setAttendanceMarks(updated)
    setSaveSuccess(false)
  }

  // Summary counts
  const presentCount = useMemo(() => {
    return Object.values(attendanceMarks).filter(s => s === 'present').length
  }, [attendanceMarks])

  const absentCount = learners.length - presentCount

  // Save Attendance (Append-Only Events)
  const handleSaveAttendance = async () => {
    setSaving(true)
    const deviceId = await db.getDeviceId()
    const nowIso = new Date().toISOString()
    const markedBy = user?.fullName || 'Volunteer'

    const newEvents: AttendanceEvent[] = []

    for (const learner of learners) {
      const status = attendanceMarks[learner.id] || 'present'
      const event: AttendanceEvent = {
        id: uuidv4(),
        learnerId: learner.id,
        batchId: selectedBatchId,
        date: selectedDate,
        status,
        markedBy,
        timestamp: nowIso,
        createdAt: nowIso,
        updatedAt: nowIso,
        deviceId,
        deleted: false,
        syncStatus: 'pending'
      }
      newEvents.push(event)
    }

    // Write all events append-only
    await db.attendanceEvents.bulkAdd(newEvents)

    // Queue outbox mutations
    for (const ev of newEvents) {
      await db.queueOutbox('attendanceEvent', ev.id, 'create', ev)
    }

    setSaving(false)
    setSaveSuccess(true)

    // Trigger sync if online
    if (navigator.onLine) {
      syncManager.syncNow()
    }

    setTimeout(() => setSaveSuccess(false), 4000)
  }

  return (
    <div className="space-y-5">
      {/* Top Header */}
      <div>
        <h2 className="text-xl sm:text-2xl font-bold text-slate-900">
          {t('attendance.title')}
        </h2>
        <p className="text-xs sm:text-sm text-slate-500">
          {t('attendance.subtitle')}
        </p>
      </div>

      {/* Selectors Bar */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex flex-wrap gap-4 items-center justify-between">
        <div className="flex flex-wrap gap-3 items-center flex-1 min-w-[280px]">
          {/* Batch Selector */}
          <div className="flex-1 min-w-[150px]">
            <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1">
              {t('attendance.selectBatch')}
            </label>
            <select
              value={selectedBatchId}
              onChange={e => setSelectedBatchId(e.target.value)}
              className="touch-target w-full px-3 py-2 text-sm font-semibold rounded-xl border border-slate-300 bg-slate-50 text-slate-900 focus:bg-white"
            >
              {batches.map(b => (
                <option key={b.id} value={b.id}>
                  {b.name} ({b.village})
                </option>
              ))}
            </select>
          </div>

          {/* Date Picker */}
          <div className="min-w-[140px]">
            <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1">
              {t('attendance.date')}
            </label>
            <div className="relative">
              <Calendar className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
              <input
                type="date"
                value={selectedDate}
                onChange={e => setSelectedDate(e.target.value)}
                className="w-full pl-9 pr-3 py-2 text-sm rounded-xl border border-slate-300 bg-slate-50 text-slate-900 font-semibold focus:bg-white"
              />
            </div>
          </div>
        </div>

        {/* Quick Summary Pill */}
        <div className="flex items-center gap-2 bg-slate-100 p-1.5 rounded-xl border border-slate-200 text-xs font-bold">
          <span className="px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-800">
            {t('attendance.totalPresent', { count: presentCount })}
          </span>
          <span className="px-2.5 py-1 rounded-lg bg-rose-100 text-rose-800">
            {t('attendance.totalAbsent', { count: absentCount })}
          </span>
        </div>
      </div>

      {/* Bulk Action Buttons */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => markAll('present')}
            className="touch-target px-3.5 py-2 text-xs font-bold rounded-xl bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100 transition-all flex items-center gap-1.5 cursor-pointer"
          >
            <CheckCheck className="w-4 h-4 text-emerald-600" />
            {t('attendance.markAllPresent')}
          </button>
          <button
            type="button"
            onClick={() => markAll('absent')}
            className="touch-target px-3.5 py-2 text-xs font-bold rounded-xl bg-rose-50 text-rose-800 border border-rose-200 hover:bg-rose-100 transition-all flex items-center gap-1.5 cursor-pointer"
          >
            <XCircle className="w-4 h-4 text-rose-600" />
            {t('attendance.markAllAbsent')}
          </button>
        </div>

        {/* Single Save Attendance Button */}
        <button
          type="button"
          onClick={handleSaveAttendance}
          disabled={saving || learners.length === 0}
          className="touch-target px-5 py-2.5 bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white font-bold text-sm rounded-xl shadow-md transition-all flex items-center gap-2 cursor-pointer"
        >
          {saving ? (
            <span className="animate-spin h-4 w-4 border-2 border-white border-t-transparent rounded-full" />
          ) : (
            <Save className="w-4 h-4" />
          )}
          <span>{t('attendance.saveAttendance')}</span>
        </button>
      </div>

      {saveSuccess && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm font-semibold flex items-center gap-2 animate-in fade-in duration-200">
          <CheckCircle2 className="w-5 h-5 text-emerald-600" />
          <span>{t('attendance.savedSuccess')}</span>
        </div>
      )}

      {/* Learners Attendance Roster */}
      {learners.length === 0 ? (
        <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-8 text-center space-y-2">
          <Users className="w-10 h-10 text-slate-300 mx-auto" />
          <p className="text-slate-600 text-sm font-medium">
            {t('attendance.noLearnersInBatch')}
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {learners.map((learner, idx) => {
            const status = attendanceMarks[learner.id] || 'present'
            const isPresent = status === 'present'

            return (
              <div
                key={learner.id}
                onClick={() => toggleStatus(learner.id)}
                className={`touch-target p-3 sm:p-4 rounded-2xl border transition-all flex items-center justify-between gap-3 cursor-pointer select-none ${
                  isPresent
                    ? 'bg-white border-slate-200 hover:border-emerald-400'
                    : 'bg-rose-50/50 border-rose-200 hover:border-rose-300'
                }`}
              >
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-full bg-slate-100 text-slate-600 flex items-center justify-center font-bold text-xs shrink-0">
                    {idx + 1}
                  </div>
                  <div>
                    <h4 className="font-bold text-slate-900 text-base leading-snug">
                      {learner.name}
                    </h4>
                    <p className="text-xs text-slate-500">
                      {learner.age} yrs • {t(`learners.level${learner.currentLevel}Short`)} • {learner.village}
                    </p>
                  </div>
                </div>

                {/* Big Accessible Toggle Button (min 52px high, 110px wide) */}
                <button
                  type="button"
                  onClick={e => {
                    e.stopPropagation()
                    toggleStatus(learner.id)
                  }}
                  className={`min-h-[50px] min-w-[110px] px-4 py-2 rounded-xl font-bold text-sm flex items-center justify-center gap-2 shadow-xs transition-all cursor-pointer ${
                    isPresent
                      ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                      : 'bg-rose-600 hover:bg-rose-700 text-white'
                  }`}
                >
                  {isPresent ? (
                    <>
                      <CheckCircle2 className="w-5 h-5" />
                      <span>{t('attendance.present')}</span>
                    </>
                  ) : (
                    <>
                      <XCircle className="w-5 h-5" />
                      <span>{t('attendance.absent')}</span>
                    </>
                  )}
                </button>
              </div>
            )
          })}
        </div>
      )}

      <div className="p-3 bg-slate-100 rounded-xl text-slate-500 text-xs flex items-center gap-2">
        <ShieldCheck className="w-4 h-4 text-teal-700 shrink-0" />
        <span>{t('attendance.appendOnlyNote')}</span>
      </div>
    </div>
  )
}
