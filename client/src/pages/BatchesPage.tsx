import React, { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { v4 as uuidv4 } from 'uuid'
import { FolderKanban, Plus, MapPin, Clock, Users, Edit2, Trash2, X, Check } from 'lucide-react'
import { db } from '../db/db'
import { useAuth } from '../context/AuthContext'
import { syncManager } from '../services/syncManager'
import type { Batch } from '../types'

export const BatchesPage: React.FC = () => {
  const { t } = useTranslation()
  const { user } = useAuth()

  const [batches, setBatches] = useState<Batch[]>([])
  const [learnerCounts, setLearnerCounts] = useState<Record<string, number>>({})
  const [loading, setLoading] = useState(true)

  // Modal state
  const [modalOpen, setModalOpen] = useState(false)
  const [editingBatch, setEditingBatch] = useState<Batch | null>(null)
  const [name, setName] = useState('')
  const [village, setVillage] = useState(user?.assignedVillage || '')
  const [schedule, setSchedule] = useState('')
  const [scheduleDays, setScheduleDays] = useState<number[]>([])
  const [startTime, setStartTime] = useState('')
  const [endTime, setEndTime] = useState('')
  const [formError, setFormError] = useState('')

  const loadBatches = async () => {
    setLoading(true)
    const allBatches = await db.batches.filter(b => !b.deleted).toArray()
    setBatches(allBatches)

    // Calculate learner counts per batch
    const allLearners = await db.learners.filter(l => !l.deleted).toArray()
    const counts: Record<string, number> = {}
    for (const l of allLearners) {
      counts[l.batchId] = (counts[l.batchId] || 0) + 1
    }
    setLearnerCounts(counts)
    setLoading(false)
  }

  useEffect(() => {
    loadBatches()
  }, [])

  const openCreateModal = () => {
    setEditingBatch(null)
    setName('')
    setVillage(user?.assignedVillage || '')
    setSchedule('')
    setScheduleDays([])
    setStartTime('')
    setEndTime('')
    setFormError('')
    setModalOpen(true)
  }

  const openEditModal = (batch: Batch) => {
    setEditingBatch(batch)
    setName(batch.name)
    setVillage(batch.village)
    setSchedule(batch.scheduleDescription)
    setScheduleDays(batch.scheduleDays || [])
    setStartTime(batch.startTime || '')
    setEndTime(batch.endTime || '')
    setFormError('')
    setModalOpen(true)
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim() || !village.trim()) {
      setFormError('Please fill in both name and village')
      return
    }
    if ((scheduleDays.length || startTime || endTime) && (!scheduleDays.length || !startTime || !endTime)) {
      setFormError(t('batches.completeRecurringSchedule'))
      return
    }

    const deviceId = await db.getDeviceId()
    const nowIso = new Date().toISOString()
    const scheduleText = schedule.trim() || (scheduleDays.length
      ? `${scheduleDays.map(day => t(`batches.weekdays.${day}`)).join(', ')} ${startTime}–${endTime}`
      : '')

    if (editingBatch) {
      // Update batch with field-level timestamps
      const updatedFields: Record<string, string> = {
        ...(editingBatch.fieldTimestamps || {})
      }
      if (name !== editingBatch.name) updatedFields.name = nowIso
      if (village !== editingBatch.village) updatedFields.village = nowIso
      if (scheduleText !== editingBatch.scheduleDescription) updatedFields.scheduleDescription = nowIso
      if (JSON.stringify(scheduleDays) !== JSON.stringify(editingBatch.scheduleDays || [])) updatedFields.scheduleDays = nowIso
      if (startTime !== (editingBatch.startTime || '')) updatedFields.startTime = nowIso
      if (endTime !== (editingBatch.endTime || '')) updatedFields.endTime = nowIso

      const updatedBatch: Batch = {
        ...editingBatch,
        name: name.trim(),
        village: village.trim(),
        scheduleDescription: scheduleText,
        scheduleDays,
        startTime: startTime || null,
        endTime: endTime || null,
        updatedAt: nowIso,
        syncStatus: 'pending',
        fieldTimestamps: updatedFields
      }

      await db.writeWithOutbox(db.batches, 'batch', 'update', updatedBatch)
    } else {
      // Create new batch with UUID v4
      const newBatch: Batch = {
        id: uuidv4(),
        name: name.trim(),
        village: village.trim(),
        volunteerId: user?.id || 'volunteer-local',
        scheduleDescription: scheduleText || 'Daily 10:00 AM',
        scheduleDays,
        startTime: startTime || null,
        endTime: endTime || null,
        createdAt: nowIso,
        updatedAt: nowIso,
        deviceId,
        deleted: false,
        syncStatus: 'pending',
        fieldTimestamps: {
          name: nowIso,
          village: nowIso,
          scheduleDescription: nowIso,
          ...(scheduleDays.length ? { scheduleDays: nowIso, startTime: nowIso, endTime: nowIso } : {})
        }
      }

      await db.writeWithOutbox(db.batches, 'batch', 'create', newBatch, 'add')
    }

    setModalOpen(false)
    await loadBatches()

    // Trigger background sync if online
    if (navigator.onLine) {
      syncManager.syncNow()
    }
  }

  const handleDelete = async (batch: Batch) => {
    if (!window.confirm(`Are you sure you want to delete batch "${batch.name}"?`)) return

    const nowIso = new Date().toISOString()
    const softDeletedBatch: Batch = {
      ...batch,
      deleted: true,
      updatedAt: nowIso,
      syncStatus: 'pending'
    }

    await db.writeWithOutbox(db.batches, 'batch', 'delete', softDeletedBatch)
    await loadBatches()

    if (navigator.onLine) {
      syncManager.syncNow()
    }
  }

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold text-slate-900">
            {t('batches.title')}
          </h2>
          <p className="text-xs sm:text-sm text-slate-500">
            Organize literacy classes and student cohorts by village
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateModal}
          className="touch-target px-4 py-2.5 bg-teal-700 hover:bg-teal-800 text-white font-bold text-sm rounded-xl shadow-xs transition-all flex items-center gap-2 cursor-pointer"
        >
          <Plus className="w-5 h-5" />
          <span>{t('batches.createNew')}</span>
        </button>
      </div>

      {/* Batches Grid */}
      {loading ? (
        <div className="p-8 text-center text-slate-400">{t('common.loading')}</div>
      ) : batches.length === 0 ? (
        <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-8 text-center space-y-3">
          <FolderKanban className="w-12 h-12 text-slate-300 mx-auto" />
          <p className="text-slate-600 font-medium text-sm">
            {t('batches.emptyBatches')}
          </p>
          <button
            type="button"
            onClick={openCreateModal}
            className="touch-target inline-flex items-center gap-2 px-4 py-2 bg-teal-50 text-teal-800 border border-teal-200 rounded-xl text-sm font-semibold hover:bg-teal-100"
          >
            <Plus className="w-4 h-4" />
            {t('batches.createNew')}
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {batches.map(batch => {
            const count = learnerCounts[batch.id] || 0
            return (
              <div
                key={batch.id}
                className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs hover:shadow-md transition-all flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <h3 className="font-bold text-slate-900 text-lg leading-snug">
                      {batch.name}
                    </h3>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEditModal(batch)}
                        className="touch-target p-1.5 text-slate-400 hover:text-teal-700 hover:bg-slate-100 rounded-lg transition-all"
                        title={t('common.edit')}
                      >
                        <Edit2 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(batch)}
                        className="touch-target p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-all"
                        title={t('common.delete')}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5 text-xs text-slate-600">
                    <div className="flex items-center gap-2">
                      <MapPin className="w-4 h-4 text-teal-600 shrink-0" />
                      <span className="font-medium text-slate-800">{batch.village}</span>
                    </div>
                    {batch.scheduleDescription && (
                      <div className="flex items-center gap-2">
                        <Clock className="w-4 h-4 text-slate-400 shrink-0" />
                        <span>{batch.scheduleDescription}</span>
                      </div>
                    )}
                  </div>
                </div>

                <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between">
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-teal-50 text-teal-800 border border-teal-200">
                    <Users className="w-3.5 h-3.5" />
                    <span>{t('batches.learnersCount', { count })}</span>
                  </div>
                  <span className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-sm ${
                    batch.syncStatus === 'synced' ? 'text-emerald-700 bg-emerald-50' : 'text-amber-700 bg-amber-50'
                  }`}>
                    {batch.syncStatus}
                  </span>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-md rounded-3xl p-6 shadow-2xl border border-slate-100 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between mb-4 pb-3 border-b border-slate-100">
              <h3 className="text-lg font-bold text-slate-900">
                {editingBatch ? t('batches.editBatch') : t('batches.createNew')}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="touch-target p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-xl"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {formError && (
              <div className="mb-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
                {formError}
              </div>
            )}

            <form onSubmit={handleSave} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                  {t('batches.name')} *
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={e => setName(e.target.value)}
                  placeholder={t('batches.namePlaceholder')}
                  className="w-full px-3.5 py-2.5 min-h-[48px] rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                  {t('batches.village')} *
                </label>
                <input
                  type="text"
                  required
                  value={village}
                  onChange={e => setVillage(e.target.value)}
                  placeholder={t('batches.villagePlaceholder')}
                  className="w-full px-3.5 py-2.5 min-h-[48px] rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                  {t('batches.schedule')}
                </label>
                <input
                  type="text"
                  value={schedule}
                  onChange={e => setSchedule(e.target.value)}
                  placeholder={t('batches.schedulePlaceholder')}
                  className="w-full px-3.5 py-2.5 min-h-[48px] rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
                />
              </div>

              <fieldset className="space-y-2">
                <legend className="block text-xs font-bold text-slate-700 uppercase tracking-wider">{t('batches.recurringDays')} ({t('common.optional')})</legend>
                <div className="flex flex-wrap gap-2">
                  {[1, 2, 3, 4, 5, 6, 7].map(day => (
                    <label key={day} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-2 text-xs font-medium text-slate-700">
                      <input type="checkbox" checked={scheduleDays.includes(day)} onChange={() => setScheduleDays(current => current.includes(day) ? current.filter(value => value !== day) : [...current, day].sort())} />
                      {t(`batches.weekdays.${day}`)}
                    </label>
                  ))}
                </div>
              </fieldset>

              <div className="grid grid-cols-2 gap-3">
                <label className="block text-xs font-bold text-slate-700">{t('batches.startTime')}
                  <input type="time" value={startTime} onChange={e => setStartTime(e.target.value)} className="mt-1 w-full px-3.5 py-2.5 min-h-[48px] rounded-xl border border-slate-300 text-sm" />
                </label>
                <label className="block text-xs font-bold text-slate-700">{t('batches.endTime')}
                  <input type="time" value={endTime} onChange={e => setEndTime(e.target.value)} className="mt-1 w-full px-3.5 py-2.5 min-h-[48px] rounded-xl border border-slate-300 text-sm" />
                </label>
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
                  className="touch-target px-5 py-2.5 bg-teal-700 hover:bg-teal-800 text-white font-bold text-sm rounded-xl shadow-xs flex items-center gap-1.5"
                >
                  <Check className="w-4 h-4" />
                  <span>{t('batches.save')}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
