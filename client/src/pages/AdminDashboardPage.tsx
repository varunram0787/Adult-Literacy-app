import React, { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
  Cell
} from 'recharts'
import {
  Users,
  CheckSquare,
  AlertTriangle,
  FolderKanban,
  Download,
  ClipboardCheck,
  FileSpreadsheet,
  MapPin,
  TrendingUp,
  WifiOff,
  GraduationCap,
  UserRoundCog
} from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { db } from '../db/db'
import { calculateAnalytics, type AnalyticsData } from '../services/analytics'

export const AdminDashboardPage: React.FC = () => {
  const { t } = useTranslation()
  const { session, isOnline } = useAuth()

  const [analytics, setAnalytics] = useState<AnalyticsData | null>(null)
  const [loading, setLoading] = useState(true)
  const [exporting, setExporting] = useState<string | null>(null)
  const [usingLocalData, setUsingLocalData] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)

  const loadData = async () => {
    setLoading(true)
    setLoadError(null)

    if (isOnline && session?.token) {
      try {
        const statsRes = await fetch('/api/admin/analytics', {
          headers: { Authorization: `Bearer ${session.token}` }
        })

        if (statsRes.ok) {
          const statsData = await statsRes.json()
          setAnalytics(statsData)
          setUsingLocalData(false)
        } else {
          setAnalytics(null)
          setUsingLocalData(false)
          setLoadError('admin.analyticsLoadFailed')
        }
      } catch {
        await computeLocalAnalytics()
        setUsingLocalData(true)
        setLoadError('admin.localFallback')
      }
    } else {
      await computeLocalAnalytics()
      setUsingLocalData(true)
    }

    setLoading(false)
  }

  const computeLocalAnalytics = async () => {
    const [allLearners, allBatches, allEvents, allAssessments] = await Promise.all([
      db.learners.filter(l => !l.deleted).toArray(),
      db.batches.filter(b => !b.deleted).toArray(),
      db.attendanceEvents.filter(a => !a.deleted).toArray(),
      db.assessments.filter(a => !a.deleted).toArray()
    ])
    setAnalytics(calculateAnalytics(
      allLearners,
      allBatches,
      allEvents,
      allAssessments
    ))
  }

  useEffect(() => {
    loadData()
  }, [isOnline, session])

  const downloadBlob = (content: string, filename: string) => {
    const blob = new Blob([content], { type: 'text/csv;charset=utf-8' })
    const url = window.URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = filename
    anchor.click()
    window.URL.revokeObjectURL(url)
  }

  const csvCell = (value: string | number | undefined) => {
    const text = String(value ?? '')
    const safeText = /^\s*[=+\-@]/.test(text) ? `'${text}` : text
    return `"${safeText.replace(/"/g, '""')}"`
  }

  const downloadCSV = async (type: 'learners' | 'attendance') => {
    setExporting(type)
    try {
      if (isOnline && session?.token) {
        const response = await fetch(`/api/admin/export/${type}.csv`, {
          headers: { Authorization: `Bearer ${session.token}` }
        })
        if (response.ok) {
          const blob = await response.blob()
          const url = window.URL.createObjectURL(blob)
          const a = document.createElement('a')
          a.href = url
          a.download = `${type}_export_${new Date().toISOString().slice(0, 10)}.csv`
          a.click()
          window.URL.revokeObjectURL(url)
          setExporting(null)
          return
        }
        throw new Error(t('admin.exportFailed'))
      }

      // Offline CSV generator fallback
      if (type === 'learners') {
        const learnersList = await db.learners.filter(l => !l.deleted).toArray()
        const headers = ['ID', 'Name', 'Age', 'Gender', 'Village', 'Language', 'Current Level', 'Batch ID']
        const rows = learnersList.map(learner => [
          learner.id, learner.name, learner.age, learner.gender, learner.village,
          learner.language, learner.currentLevel, learner.batchId
        ])
        downloadBlob(
          [headers, ...rows].map(row => row.map(csvCell).join(',')).join('\r\n'),
          `local_learners_${new Date().toISOString().slice(0, 10)}.csv`
        )
      } else {
        const events = await db.attendanceEvents.filter(e => !e.deleted).toArray()
        const headers = ['ID', 'Learner ID', 'Batch ID', 'Date', 'Status', 'Marked By', 'Timestamp']
        const rows = events.map(event => [
          event.id, event.learnerId, event.batchId, event.date, event.status,
          event.markedBy, event.timestamp
        ])
        downloadBlob(
          [headers, ...rows].map(row => row.map(csvCell).join(',')).join('\r\n'),
          `local_attendance_${new Date().toISOString().slice(0, 10)}.csv`
        )
      }
    } catch (error) {
      window.alert(error instanceof Error ? error.message : t('admin.exportFailed'))
    } finally {
      setExporting(null)
    }
  }

  const funnelColors = ['#94a3b8', '#38bdf8', '#fbbf24', '#c084fc', '#34d399']

  if (loading) {
    return (
      <div className="p-12 text-center text-slate-400">
        <span className="inline-block animate-spin h-6 w-6 border-2 border-teal-700 border-t-transparent rounded-full mb-2" />
        <p className="text-xs font-semibold">{t('common.loading')}</p>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* Top Bar with CSV Exports */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold text-slate-900">
            {t('admin.title')}
          </h2>
          <p className="text-xs sm:text-sm text-slate-500">
            {t('admin.subtitle')}
          </p>
        </div>

        {/* CSV Export Buttons */}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => downloadCSV('learners')}
            disabled={exporting !== null}
            className="touch-target px-3.5 py-2 bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 font-bold text-xs rounded-xl shadow-xs transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <FileSpreadsheet className="w-4 h-4 text-teal-700" />
            <span>{exporting === 'learners' ? t('admin.downloading') : t('admin.exportLearnersCSV')}</span>
          </button>
          <button
            type="button"
            onClick={() => downloadCSV('attendance')}
            disabled={exporting !== null}
            className="touch-target px-3.5 py-2 bg-teal-700 hover:bg-teal-800 text-white font-bold text-xs rounded-xl shadow-xs transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Download className="w-4 h-4" />
            <span>{exporting === 'attendance' ? t('admin.downloading') : t('admin.exportAttendanceCSV')}</span>
          </button>
        </div>
      </div>

      {usingLocalData && (
        <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-amber-800 text-xs flex items-center gap-2">
          <WifiOff className="w-4 h-4 shrink-0 text-amber-600" />
          <span>{t('admin.localDataNotice')}</span>
        </div>
      )}
      {loadError && (
        <div role="alert" className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs">
          {t(loadError)}
        </div>
      )}

      <section aria-label={t('admin.roleToolsTitle')} className="grid gap-3 sm:grid-cols-2">
        <Link
          to="/learners"
          className="flex items-start gap-3 rounded-2xl border border-teal-200 bg-white p-4 shadow-xs transition-colors hover:bg-teal-50"
        >
          <UserRoundCog className="mt-0.5 h-5 w-5 shrink-0 text-teal-700" />
          <span>
            <span className="block font-bold text-slate-900">{t('admin.manageLearners')}</span>
            <span className="mt-1 block text-xs text-slate-600">{t('admin.manageLearnersDescription')}</span>
          </span>
        </Link>
        <Link
          to="/learner-mode"
          className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-white p-4 shadow-xs transition-colors hover:bg-amber-50"
        >
          <GraduationCap className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
          <span>
            <span className="block font-bold text-slate-900">{t('admin.openLearnerView')}</span>
            <span className="mt-1 block text-xs text-slate-600">{t('admin.openLearnerViewDescription')}</span>
          </span>
        </Link>
      </section>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4">
        <div className="bg-white p-4 sm:p-5 rounded-3xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-bold uppercase tracking-wider">{t('admin.totalEnrollment')}</span>
            <Users className="w-5 h-5 text-teal-700" />
          </div>
          <div className="text-2xl sm:text-3xl font-black text-slate-900">
            {analytics ? analytics.totalLearners : '—'}
          </div>
          <span className="text-[11px] text-teal-700 font-semibold mt-1 block">Active across all cohorts</span>
        </div>

        <div className="bg-white p-4 sm:p-5 rounded-3xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-bold uppercase tracking-wider">{t('admin.overallAttendance')}</span>
            <CheckSquare className="w-5 h-5 text-emerald-600" />
          </div>
          <div className="text-2xl sm:text-3xl font-black text-slate-900">
            {analytics?.overallAttendanceRate == null ? '—' : `${analytics.overallAttendanceRate}%`}
          </div>
          <span className="text-[11px] text-slate-500 font-semibold mt-1 block">
            {analytics ? t('admin.attendanceRecords', { count: analytics.attendanceRecords }) : '—'}
          </span>
        </div>

        <div className="bg-white p-4 sm:p-5 rounded-3xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-bold uppercase tracking-wider">{t('admin.atRiskCount')}</span>
            <AlertTriangle className="w-5 h-5 text-amber-500" />
          </div>
          <div className="text-2xl sm:text-3xl font-black text-amber-600">
            {analytics ? analytics.atRiskCount : '—'}
          </div>
          <span className="text-[11px] text-amber-700 font-semibold mt-1 block">{t('admin.riskRuleLabel')}</span>
        </div>

        <div className="bg-white p-4 sm:p-5 rounded-3xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-bold uppercase tracking-wider">{t('admin.activeBatches')}</span>
            <FolderKanban className="w-5 h-5 text-teal-600" />
          </div>
          <div className="text-2xl sm:text-3xl font-black text-slate-900">
            {analytics ? analytics.totalBatches : '—'}
          </div>
          <span className="text-[11px] text-slate-500 font-semibold mt-1 block">{t('admin.activeBatches')}</span>
        </div>

        <div className="bg-white p-4 sm:p-5 rounded-3xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-bold uppercase tracking-wider">{t('admin.assessments')}</span>
            <ClipboardCheck className="w-5 h-5 text-indigo-600" />
          </div>
          <div className="text-2xl sm:text-3xl font-black text-slate-900">
            {analytics ? analytics.assessmentCount : '—'}
          </div>
          <span className="text-[11px] text-slate-500 font-semibold mt-1 block">{t('admin.assessmentsRecorded')}</span>
        </div>
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* 1. Literacy Level Progression Funnel */}
        <div className="bg-white p-5 sm:p-6 rounded-3xl border border-slate-200 shadow-xs space-y-4">
          <h3 className="font-bold text-slate-900 text-base flex items-center gap-2">
            <TrendingUp className="w-5 h-5 text-teal-700" />
            <span>{t('admin.levelFunnel')}</span>
          </h3>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={analytics?.levelFunnel || []}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                <XAxis dataKey="level" tick={{ fontSize: 12, fontWeight: 'bold' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                <Tooltip
                  formatter={(val: any, _name: any, item: any) => [
                    `${val} learners`,
                    item.payload.name
                  ]}
                  contentStyle={{ borderRadius: '12px', border: '1px solid #e2e8f0' }}
                />
                <Bar dataKey="count" radius={[8, 8, 0, 0]}>
                  {(analytics?.levelFunnel || []).map((_, index) => (
                    <Cell key={`cell-${index}`} fill={funnelColors[index % funnelColors.length]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="flex flex-wrap gap-2 text-xs">
            {(analytics?.levelFunnel || []).map((item, i) => (
              <span key={i} className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-slate-100 text-slate-700">
                <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: funnelColors[i] }} />
                {item.level}: {item.count}
              </span>
            ))}
          </div>
        </div>

        {/* 2. Village Attendance Rate */}
        <div className="bg-white p-5 sm:p-6 rounded-3xl border border-slate-200 shadow-xs space-y-4">
          <h3 className="font-bold text-slate-900 text-base flex items-center gap-2">
            <MapPin className="w-5 h-5 text-teal-700" />
            <span>{t('admin.villageAttendance')}</span>
          </h3>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={analytics?.villageAttendance || []} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#f1f5f9" />
                <XAxis type="number" domain={[0, 100]} unit="%" tick={{ fontSize: 12 }} />
                <YAxis dataKey="village" type="category" tick={{ fontSize: 12, fontWeight: 'bold' }} width={90} />
                <Tooltip
                  formatter={(val: any) => [`${val}% Attendance`, 'Rate']}
                  contentStyle={{ borderRadius: '12px', border: '1px solid #e2e8f0' }}
                />
                <Bar dataKey="rate" fill="#0d9488" radius={[0, 8, 8, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white p-5 sm:p-6 rounded-3xl border border-slate-200 shadow-xs space-y-4">
          <h3 className="font-bold text-slate-900 text-base flex items-center gap-2">
            <FolderKanban className="w-5 h-5 text-teal-700" />
            <span>{t('admin.batchAttendance')}</span>
          </h3>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={analytics?.batchAttendance || []} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#f1f5f9" />
                <XAxis type="number" domain={[0, 100]} unit="%" tick={{ fontSize: 12 }} />
                <YAxis dataKey="batch" type="category" tick={{ fontSize: 12, fontWeight: 'bold' }} width={110} />
                <Tooltip
                  formatter={(value: any) => [value == null ? t('admin.noAttendanceData') : `${value}%`, t('admin.attendanceRate')]}
                  labelFormatter={(_label: any, items: readonly any[]) =>
                    items[0]?.payload?.village ?? ''
                  }
                  contentStyle={{ borderRadius: '12px', border: '1px solid #e2e8f0' }}
                />
                <Bar dataKey="rate" fill="#0d9488" radius={[0, 8, 8, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      <div className="bg-white p-5 sm:p-6 rounded-3xl border border-slate-200 shadow-xs space-y-4">
        <h3 className="font-bold text-slate-900 text-base">{t('admin.volunteerActivity')}</h3>
        {analytics?.volunteerActivity.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="text-xs uppercase text-slate-500 border-b">
                <tr>
                  <th className="py-2 pr-4">{t('admin.volunteer')}</th>
                  <th className="py-2 px-4">{t('admin.sessions')}</th>
                  <th className="py-2 pl-4">{t('admin.assessments')}</th>
                </tr>
              </thead>
              <tbody>
                {analytics.volunteerActivity.map(activity => (
                  <tr key={activity.volunteer} className="border-b last:border-0">
                    <td className="py-3 pr-4 font-medium">{activity.volunteer}</td>
                    <td className="py-3 px-4">{activity.sessions}</td>
                    <td className="py-3 pl-4">{activity.assessments}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-slate-500">{t('admin.noVolunteerActivity')}</p>
        )}
        <p className="text-xs text-slate-500">{t('admin.analyticsMethod')}</p>
      </div>
    </div>
  )
}
