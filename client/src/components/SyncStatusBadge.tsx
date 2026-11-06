import React, { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { WifiOff, RefreshCw, CheckCircle2, Clock, CloudAlert, AlertCircle } from 'lucide-react'
import { syncManager, type SyncState } from '../services/syncManager'

export const SyncStatusBadge: React.FC = () => {
  const { t } = useTranslation()
  const [status, setStatus] = useState<SyncState>('synced')
  const [pendingCount, setPendingCount] = useState(0)
  const [lastSync, setLastSync] = useState<string | null>(null)
  const [syncError, setSyncError] = useState<string | null>(null)
  const [isSyncing, setIsSyncing] = useState(false)

  const updateStatus = async () => {
    const s = await syncManager.getSyncStatus()
    setStatus(s.state)
    setPendingCount(s.pendingCount)
    setLastSync(s.lastSync)
    setSyncError(s.error)
  }

  useEffect(() => {
    updateStatus()
    const unsubscribe = syncManager.subscribe(() => {
      updateStatus()
    })

    const handleOnline = () => {
      updateStatus()
      // Automatic sync trigger on online event
      void syncManager.syncForActiveSession()
    }
    const handleOffline = () => updateStatus()

    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)

    // Periodic check every 10s
    const timer = setInterval(updateStatus, 10000)

    return () => {
      unsubscribe()
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
      clearInterval(timer)
    }
  }, [])

  const handleManualSync = async () => {
    if (isSyncing) return
    setIsSyncing(true)
    try {
      await syncManager.syncNow({ force: true })
    } finally {
      setIsSyncing(false)
      await updateStatus()
    }
  }

  const formatLastSync = (iso: string | null) => {
    if (!iso) return t('app.neverSynced')
    try {
      const d = new Date(iso)
      return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    } catch {
      return iso
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {/* Status Chip */}
      {status === 'offline' && (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold bg-amber-500/15 text-amber-700 border border-amber-500/30">
          <WifiOff className="w-3.5 h-3.5" />
          {t('app.offlineBadge')}
        </span>
      )}

      {status === 'syncing' && (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold bg-teal-500/15 text-teal-700 border border-teal-500/30">
          <RefreshCw className="w-3.5 h-3.5 animate-spin" />
          {t('app.syncing')}
        </span>
      )}

      {status === 'pending' && (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold bg-yellow-500/15 text-yellow-800 border border-yellow-500/30">
          <CloudAlert className="w-3.5 h-3.5" />
          {t('app.pending', { count: pendingCount })}
        </span>
      )}

      {status === 'error' && (
        <span
          role="alert"
          title={syncError || undefined}
          className="inline-flex max-w-[240px] items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold bg-rose-500/15 text-rose-700 border border-rose-500/30"
        >
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">{syncError || 'Synchronization failed'}</span>
        </span>
      )}

      {status === 'synced' && (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold bg-emerald-500/15 text-emerald-700 border border-emerald-500/30">
          <CheckCircle2 className="w-3.5 h-3.5" />
          {t('app.synced')}
        </span>
      )}

      {/* Last sync time */}
      <span className="hidden sm:inline-flex items-center gap-1 text-[11px] text-slate-500">
        <Clock className="w-3 h-3" />
        {t('app.lastSync', { time: formatLastSync(lastSync) })}
      </span>

      {/* Manual Sync Button */}
      <button
        type="button"
        onClick={handleManualSync}
        disabled={isSyncing || !navigator.onLine}
        className="touch-target px-3 py-1.5 text-xs font-bold rounded-xl bg-teal-700 hover:bg-teal-800 active:bg-teal-900 text-white shadow-xs transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
        title={!navigator.onLine ? 'Connect to internet to sync' : 'Sync local changes with server'}
      >
        <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
        <span>{t('app.syncNow')}</span>
      </button>
    </div>
  )
}
