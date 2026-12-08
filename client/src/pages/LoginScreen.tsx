import React, { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { BookOpen, Wifi, WifiOff, Lock, User, AlertCircle, ShieldCheck } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { LanguageSelector } from '../components/LanguageSelector'

export const LoginScreen: React.FC = () => {
  const { t } = useTranslation()
  const { login, loginDemoLearner, isOnline, user } = useAuth()
  const navigate = useNavigate()

  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (user) {
      navigate(user.role === 'admin' ? '/admin' : user.role === 'learner' ? '/learner' : '/batches', { replace: true })
    }
  }, [navigate, user])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setLoading(true)

    try {
      const res = await login(username, password)
      if (!res.success) {
        setError(res.error || 'auth.invalidCredentials')
      }
    } catch {
      setError('auth.invalidCredentials')
    } finally {
      setLoading(false)
    }
  }

  const handleDemoLearner = async () => {
    setError(null)
    setLoading(true)
    const result = await loginDemoLearner()
    if (!result.success) setError(result.error || 'auth.demoLearnerUnavailable')
    setLoading(false)
  }

  return (
    <div className="min-h-screen bg-gradient-to-b from-teal-800 to-slate-900 flex flex-col justify-center items-center px-4 py-8">
      {/* Top Bar with Language Selector */}
      <div className="w-full max-w-md flex justify-between items-center mb-6">
        <div className="flex items-center gap-2">
          {isOnline ? (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
              <Wifi className="w-3.5 h-3.5" />
              {t('app.onlineBadge')}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-amber-500/20 text-amber-300 border border-amber-500/40">
              <WifiOff className="w-3.5 h-3.5" />
              {t('app.offlineBadge')}
            </span>
          )}
        </div>
        <LanguageSelector compact />
      </div>

      {/* Main Card */}
      <div className="w-full max-w-md bg-white rounded-3xl shadow-2xl p-6 sm:p-8 border border-slate-100">
        <div className="text-center mb-6">
          <div className="w-16 h-16 bg-teal-100 text-teal-800 rounded-2xl flex items-center justify-center mx-auto mb-3 shadow-inner">
            <BookOpen className="w-9 h-9" />
          </div>
          <h1 className="text-2xl font-bold text-slate-900 leading-tight">
            {t('app.title')}
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            {t('auth.loginSubtitle')}
          </p>
        </div>

        {error && (
          <div className="mb-5 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs sm:text-sm flex items-start gap-2.5">
            <AlertCircle className="w-5 h-5 shrink-0 mt-0.5 text-rose-500" />
            <div>
              <span>{t(error, { defaultValue: error })}</span>
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
              {t('auth.emailOrUsername')}
            </label>
            <div className="relative">
              <User className="w-5 h-5 absolute left-3.5 top-3.5 text-slate-400" />
              <input
                type="text"
                required
                value={username}
                onChange={e => setUsername(e.target.value)}
                className="w-full pl-11 pr-4 py-3 min-h-[48px] rounded-xl border border-slate-300 bg-slate-50 text-slate-900 text-base focus:bg-white focus:ring-2 focus:ring-teal-600 focus:border-teal-600 transition-all"
                placeholder="name@example.com"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
              {t('auth.password')}
            </label>
            <div className="relative">
              <Lock className="w-5 h-5 absolute left-3.5 top-3.5 text-slate-400" />
              <input
                type="password"
                required
                value={password}
                onChange={e => setPassword(e.target.value)}
                className="w-full pl-11 pr-4 py-3 min-h-[48px] rounded-xl border border-slate-300 bg-slate-50 text-slate-900 text-base focus:bg-white focus:ring-2 focus:ring-teal-600 focus:border-teal-600 transition-all"
                placeholder="••••••••"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full min-h-[48px] py-3.5 px-4 bg-teal-700 hover:bg-teal-800 active:bg-teal-900 text-white font-bold text-base rounded-xl shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            {loading ? (
              <span className="inline-block animate-spin rounded-full h-5 w-5 border-2 border-white border-t-transparent" />
            ) : (
              <>
                <ShieldCheck className="w-5 h-5" />
                {t('auth.loginButton')}
              </>
            )}
          </button>
        </form>

        <div className="mt-5 text-center">
          <Link
            to="/guest"
            className="text-sm font-semibold text-teal-800 underline underline-offset-4 hover:text-teal-900"
          >
            {t('auth.continueAsGuest')}
          </Link>
        </div>
        {import.meta.env.DEV && (
          <div className="mt-6 border-t border-slate-200 pt-5 text-center">
            <button
              type="button"
              onClick={handleDemoLearner}
              disabled={loading}
              className="touch-target rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
            >
              Demo Learner (development only)
            </button>
          </div>
        )}
      </div>

      <div className="mt-6 text-center text-xs text-teal-200/80 max-w-sm">
        🔒 Offline credentials are encrypted via PBKDF2 Web Crypto with 7-day secure rolling sessions.
      </div>
    </div>
  )
}
