import React, { useEffect, useState, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { v4 as uuidv4 } from 'uuid'
import {
  UserPlus,
  Search,
  Filter,
  Phone,
  MapPin,
  Award,
  AlertTriangle,
  Edit2,
  Trash2,
  X,
  Check,
  UserCheck
} from 'lucide-react'
import { db } from '../db/db'
import { syncManager } from '../services/syncManager'
import { evaluateDropoutRisk } from '../services/dropoutRisk'
import { learnerFormSchema, type LearnerFormData } from '../schemas/learnerSchema'
import type { Learner, Batch, AttendanceEvent, LiteracyLevel } from '../types'

export const LearnersPage: React.FC = () => {
  const { t } = useTranslation()

  const [learners, setLearners] = useState<Learner[]>([])
  const [batches, setBatches] = useState<Batch[]>([])
  const [attendanceEvents, setAttendanceEvents] = useState<AttendanceEvent[]>([])
  const [loading, setLoading] = useState(true)

  // Filter & search state
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedBatchId, setSelectedBatchId] = useState<string>('all')

  // Modal state
  const [modalOpen, setModalOpen] = useState(false)
  const [editingLearner, setEditingLearner] = useState<Learner | null>(null)
  const [formData, setFormData] = useState<Partial<LearnerFormData>>({
    name: '',
    age: 30,
    gender: 'female',
    village: '',
    phone: '',
    language: 'kn',
    baselineLevel: 0,
    batchId: ''
  })
  const [formErrors, setFormErrors] = useState<Record<string, string>>({})

  const loadData = async () => {
    setLoading(true)
    const [allLearners, allBatches, allEvents] = await Promise.all([
      db.learners.filter(l => !l.deleted).toArray(),
      db.batches.filter(b => !b.deleted).toArray(),
      db.attendanceEvents.filter(a => !a.deleted).toArray()
    ])
    setLearners(allLearners)
    setBatches(allBatches)
    setAttendanceEvents(allEvents)
    setLoading(false)
  }

  useEffect(() => {
    loadData()
  }, [])

  // Calculate dropout risk for all learners
  const riskMap = useMemo(() => {
    const map = new Map<string, boolean>()
    const sessionDatesByBatch = new Map<string, string[]>()

    // Collect dates per batch
    for (const ev of attendanceEvents) {
      const dates = sessionDatesByBatch.get(ev.batchId) || []
      if (!dates.includes(ev.date)) {
        dates.push(ev.date)
        sessionDatesByBatch.set(ev.batchId, dates)
      }
    }

    for (const l of learners) {
      const learnerEvents = attendanceEvents.filter(e => e.learnerId === l.id)
      const batchDates = sessionDatesByBatch.get(l.batchId) || []
      const risk = evaluateDropoutRisk(l, learnerEvents, batchDates)
      map.set(l.id, risk.isAtRisk)
    }
    return map
  }, [learners, attendanceEvents])

  // Filtered learners
  const filteredLearners = useMemo(() => {
    return learners.filter(l => {
      const matchesBatch = selectedBatchId === 'all' || l.batchId === selectedBatchId
      const matchesSearch =
        searchQuery === '' ||
        l.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        l.village.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (l.phone && l.phone.includes(searchQuery))
      return matchesBatch && matchesSearch
    })
  }, [learners, selectedBatchId, searchQuery])

  const openCreateModal = () => {
    setEditingLearner(null)
    setFormData({
      name: '',
      age: 28,
      gender: 'female',
      village: batches[0]?.village || '',
      phone: '',
      language: 'kn',
      baselineLevel: 0,
      batchId: batches[0]?.id || ''
    })
    setFormErrors({})
    setModalOpen(true)
  }

  const openEditModal = (learner: Learner) => {
    setEditingLearner(learner)
    setFormData({
      name: learner.name,
      age: learner.age,
      gender: learner.gender,
      village: learner.village,
      phone: learner.phone || '',
      language: learner.language,
      baselineLevel: learner.baselineLevel,
      batchId: learner.batchId
    })
    setFormErrors({})
    setModalOpen(true)
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    setFormErrors({})

    const validation = learnerFormSchema.safeParse(formData)
    if (!validation.success) {
      const errors: Record<string, string> = {}
      validation.error.issues.forEach(issue => {
        if (issue.path[0]) {
          errors[issue.path[0].toString()] = issue.message
        }
      })
      setFormErrors(errors)
      return
    }

    const validData = validation.data
    const deviceId = await db.getDeviceId()
    const nowIso = new Date().toISOString()

    if (editingLearner) {
      // Update with field-level timestamps
      const fieldTimestamps: Record<string, string> = {
        ...(editingLearner.fieldTimestamps || {})
      }

      if (validData.name !== editingLearner.name) fieldTimestamps.name = nowIso
      if (validData.age !== editingLearner.age) fieldTimestamps.age = nowIso
      if (validData.gender !== editingLearner.gender) fieldTimestamps.gender = nowIso
      if (validData.village !== editingLearner.village) fieldTimestamps.village = nowIso
      if (validData.phone !== editingLearner.phone) fieldTimestamps.phone = nowIso
      if (validData.language !== editingLearner.language) fieldTimestamps.language = nowIso
      if (validData.batchId !== editingLearner.batchId) fieldTimestamps.batchId = nowIso

      const updatedLearner: Learner = {
        ...editingLearner,
        name: validData.name,
        age: validData.age,
        gender: validData.gender,
        village: validData.village,
        phone: validData.phone || undefined,
        language: validData.language,
        batchId: validData.batchId,
        updatedAt: nowIso,
        syncStatus: 'pending',
        fieldTimestamps
      }

      await db.learners.put(updatedLearner)
      await db.queueOutbox('learner', updatedLearner.id, 'update', updatedLearner)
    } else {
      // Register New Learner with UUID v4
      const newLearner: Learner = {
        id: uuidv4(),
        name: validData.name,
        age: validData.age,
        gender: validData.gender,
        village: validData.village,
        phone: validData.phone || undefined,
        language: validData.language,
        baselineLevel: validData.baselineLevel as LiteracyLevel,
        currentLevel: validData.baselineLevel as LiteracyLevel,
        batchId: validData.batchId,
        createdAt: nowIso,
        updatedAt: nowIso,
        deviceId,
        deleted: false,
        syncStatus: 'pending',
        fieldTimestamps: {
          name: nowIso,
          age: nowIso,
          gender: nowIso,
          village: nowIso,
          phone: nowIso,
          language: nowIso,
          baselineLevel: nowIso,
          currentLevel: nowIso,
          batchId: nowIso
        }
      }

      await db.learners.add(newLearner)
      await db.queueOutbox('learner', newLearner.id, 'create', newLearner)
    }

    setModalOpen(false)
    await loadData()

    if (navigator.onLine) {
      syncManager.syncNow()
    }
  }

  const handleDelete = async (learner: Learner) => {
    if (!window.confirm(`Delete learner "${learner.name}"?`)) return

    const nowIso = new Date().toISOString()
    const softDeleted: Learner = {
      ...learner,
      deleted: true,
      updatedAt: nowIso,
      syncStatus: 'pending'
    }

    await db.learners.put(softDeleted)
    await db.queueOutbox('learner', learner.id, 'delete', softDeleted)
    await loadData()

    if (navigator.onLine) {
      syncManager.syncNow()
    }
  }

  const getLevelBadge = (level: LiteracyLevel) => {
    const colors = [
      'bg-slate-100 text-slate-700 border-slate-300',
      'bg-blue-50 text-blue-800 border-blue-200',
      'bg-amber-50 text-amber-800 border-amber-200',
      'bg-purple-50 text-purple-800 border-purple-200',
      'bg-emerald-50 text-emerald-800 border-emerald-200'
    ]
    return (
      <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold border ${colors[level]}`}>
        <Award className="w-3 h-3" />
        {t(`learners.level${level}Short`)}
      </span>
    )
  }

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold text-slate-900">
            {t('learners.title')} ({filteredLearners.length})
          </h2>
          <p className="text-xs sm:text-sm text-slate-500">
            Field learner roster, current literacy level, and risk status
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateModal}
          disabled={batches.length === 0}
          className="touch-target px-4 py-2.5 bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white font-bold text-sm rounded-xl shadow-xs transition-all flex items-center gap-2 cursor-pointer"
        >
          <UserPlus className="w-5 h-5" />
          <span>{t('learners.registerNew')}</span>
        </button>
      </div>

      {batches.length === 0 && (
        <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-sm">
          ⚠️ Please create at least one batch first before registering learners.
        </div>
      )}

      {/* Filter and Search Bar */}
      <div className="flex flex-wrap gap-3 items-center bg-white p-3 rounded-2xl border border-slate-200 shadow-xs">
        {/* Search Input */}
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 absolute left-3.5 top-3.5 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder={t('learners.searchPlaceholder')}
            className="w-full pl-10 pr-4 py-2 text-sm rounded-xl border border-slate-300 bg-slate-50 focus:bg-white focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
          />
        </div>

        {/* Batch Filter Dropdown */}
        <div className="flex items-center gap-1.5 min-w-[160px]">
          <Filter className="w-4 h-4 text-slate-500 shrink-0" />
          <select
            value={selectedBatchId}
            onChange={e => setSelectedBatchId(e.target.value)}
            className="touch-target w-full px-3 py-2 text-xs font-semibold rounded-xl border border-slate-300 bg-slate-50 text-slate-700 focus:bg-white"
          >
            <option value="all">All Batches</option>
            {batches.map(b => (
              <option key={b.id} value={b.id}>
                {b.name} ({b.village})
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Learners List */}
      {loading ? (
        <div className="p-8 text-center text-slate-400">{t('common.loading')}</div>
      ) : filteredLearners.length === 0 ? (
        <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-8 text-center space-y-3">
          <UserCheck className="w-12 h-12 text-slate-300 mx-auto" />
          <p className="text-slate-600 font-medium text-sm">
            {t('learners.emptyLearners')}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredLearners.map(learner => {
            const isAtRisk = riskMap.get(learner.id) || false
            const batch = batches.find(b => b.id === learner.batchId)

            return (
              <div
                key={learner.id}
                className={`bg-white rounded-2xl border p-4 shadow-xs transition-all flex flex-col justify-between ${
                  isAtRisk ? 'border-amber-300 bg-amber-50/20' : 'border-slate-200'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="font-bold text-slate-900 text-base">
                          {learner.name}
                        </h3>
                        {isAtRisk && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-300">
                            <AlertTriangle className="w-3 h-3 text-amber-600" />
                            {t('learners.atRiskBadge')}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 font-medium mt-0.5">
                        {learner.age} yrs • {t(`learners.${learner.gender}`)} • {batch?.name || learner.village}
                      </p>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEditModal(learner)}
                        className="touch-target p-1.5 text-slate-400 hover:text-teal-700 hover:bg-slate-100 rounded-lg transition-all"
                        title={t('common.edit')}
                      >
                        <Edit2 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(learner)}
                        className="touch-target p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-all"
                        title={t('common.delete')}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {getLevelBadge(learner.currentLevel)}
                    <span className="text-[11px] font-medium text-slate-500 bg-slate-100 px-2 py-0.5 rounded-md">
                      Language: {learner.language.toUpperCase()}
                    </span>
                  </div>

                  {learner.phone && (
                    <div className="mt-2 text-xs text-slate-600 flex items-center gap-1.5">
                      <Phone className="w-3.5 h-3.5 text-slate-400" />
                      <a href={`tel:${learner.phone}`} className="hover:text-teal-700 hover:underline">
                        {learner.phone}
                      </a>
                    </div>
                  )}
                </div>

                <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-400">
                  <span className="flex items-center gap-1">
                    <MapPin className="w-3 h-3 text-slate-400" />
                    {learner.village}
                  </span>
                  <span className={`font-semibold uppercase tracking-wider text-[9px] px-1.5 py-0.5 rounded-sm ${
                    learner.syncStatus === 'synced' ? 'text-emerald-700 bg-emerald-50' : 'text-amber-700 bg-amber-50'
                  }`}>
                    {learner.syncStatus}
                  </span>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* Registration & Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white w-full max-w-lg rounded-3xl p-6 shadow-2xl border border-slate-100 my-8">
            <div className="flex items-center justify-between mb-4 pb-3 border-b border-slate-100">
              <h3 className="text-lg font-bold text-slate-900">
                {editingLearner ? t('learners.editLearner') : t('learners.registerNew')}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="touch-target p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-xl"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4">
              {/* Name */}
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                  {t('learners.name')} *
                </label>
                <input
                  type="text"
                  required
                  value={formData.name || ''}
                  onChange={e => setFormData({ ...formData, name: e.target.value })}
                  placeholder="e.g., Lakshmi Devi"
                  className="w-full px-3.5 py-2.5 min-h-[48px] rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
                />
                {formErrors.name && (
                  <p className="text-rose-600 text-xs mt-1">{formErrors.name}</p>
                )}
              </div>

              {/* Age & Gender */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                    {t('learners.age')} *
                  </label>
                  <input
                    type="number"
                    min="12"
                    max="105"
                    required
                    value={formData.age || ''}
                    onChange={e => setFormData({ ...formData, age: Number(e.target.value) })}
                    className="w-full px-3.5 py-2.5 min-h-[48px] rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
                  />
                  {formErrors.age && (
                    <p className="text-rose-600 text-xs mt-1">{formErrors.age}</p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                    {t('learners.gender')} *
                  </label>
                  <select
                    value={formData.gender || 'female'}
                    onChange={e => setFormData({ ...formData, gender: e.target.value as any })}
                    className="touch-target w-full px-3 py-2.5 min-h-[48px] rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-teal-600 focus:border-teal-600 bg-white"
                  >
                    <option value="female">{t('learners.female')}</option>
                    <option value="male">{t('learners.male')}</option>
                    <option value="other">{t('learners.other')}</option>
                  </select>
                </div>
              </div>

              {/* Village & Phone */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                    {t('learners.village')} *
                  </label>
                  <input
                    type="text"
                    required
                    value={formData.village || ''}
                    onChange={e => setFormData({ ...formData, village: e.target.value })}
                    placeholder="e.g., Shivapura"
                    className="w-full px-3.5 py-2.5 min-h-[48px] rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                    {t('learners.phone')}
                  </label>
                  <input
                    type="tel"
                    value={formData.phone || ''}
                    onChange={e => setFormData({ ...formData, phone: e.target.value })}
                    placeholder="+91 98765 43210"
                    className="w-full px-3.5 py-2.5 min-h-[48px] rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-teal-600 focus:border-teal-600"
                  />
                </div>
              </div>

              {/* Language & Batch */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                    {t('learners.language')} *
                  </label>
                  <select
                    value={formData.language || 'kn'}
                    onChange={e => setFormData({ ...formData, language: e.target.value as any })}
                    className="touch-target w-full px-3 py-2.5 min-h-[48px] rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-teal-600 focus:border-teal-600 bg-white"
                  >
                    <option value="kn">ಕನ್ನಡ (Kannada)</option>
                    <option value="hi">हिन्दी (Hindi)</option>
                    <option value="en">English</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                    {t('learners.batch')} *
                  </label>
                  <select
                    value={formData.batchId || ''}
                    onChange={e => setFormData({ ...formData, batchId: e.target.value })}
                    className="touch-target w-full px-3 py-2.5 min-h-[48px] rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-teal-600 focus:border-teal-600 bg-white"
                  >
                    {batches.map(b => (
                      <option key={b.id} value={b.id}>
                        {b.name} ({b.village})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Baseline Level (Only set on registration) */}
              {!editingLearner && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                    {t('learners.baselineLevel')} *
                  </label>
                  <select
                    value={formData.baselineLevel ?? 0}
                    onChange={e => setFormData({ ...formData, baselineLevel: Number(e.target.value) as any })}
                    className="touch-target w-full px-3 py-2.5 min-h-[48px] rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-teal-600 focus:border-teal-600 bg-white"
                  >
                    <option value={0}>{t('learners.level0')}</option>
                    <option value={1}>{t('learners.level1')}</option>
                    <option value={2}>{t('learners.level2')}</option>
                    <option value={3}>{t('learners.level3')}</option>
                    <option value={4}>{t('learners.level4')}</option>
                  </select>
                </div>
              )}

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
                  <span>{t('learners.save')}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
