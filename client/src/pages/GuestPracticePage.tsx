import React from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, Info } from 'lucide-react'
import { Link } from 'react-router-dom'
import { LearnerAudioPage } from './LearnerAudioPage'

export const GuestPracticePage: React.FC = () => {
  const { t } = useTranslation()

  return (
    <main className="min-h-screen bg-slate-50 px-3 py-4 sm:px-6 sm:py-6">
      <div className="mx-auto max-w-4xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            to="/login"
            className="inline-flex min-h-11 items-center gap-2 rounded-xl px-3 font-semibold text-teal-800 hover:bg-teal-50"
          >
            <ArrowLeft className="h-4 w-4" />
            {t('auth.backToLogin')}
          </Link>
          <p className="inline-flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
            <Info className="h-4 w-4 shrink-0" />
            {t('auth.guestPracticeNotice')}
          </p>
        </div>
        <LearnerAudioPage />
      </div>
    </main>
  )
}
