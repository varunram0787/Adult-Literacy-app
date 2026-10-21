import React from 'react'
import { useTranslation } from 'react-i18next'
import { Globe } from 'lucide-react'

export const LanguageSelector: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { i18n } = useTranslation()

  const languages = [
    { code: 'en', label: 'English', short: 'EN' },
    { code: 'kn', label: 'ಕನ್ನಡ', short: 'ಕನ್ನಡ' },
    { code: 'hi', label: 'हिन्दी', short: 'हिन्दी' }
  ]

  const currentLang = i18n.language ? i18n.language.split('-')[0] : 'en'

  return (
    <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200">
      <Globe className="w-4 h-4 text-slate-500 ml-1.5 hidden sm:inline" />
      {languages.map(lang => {
        const isActive = currentLang === lang.code
        return (
          <button
            key={lang.code}
            type="button"
            onClick={() => i18n.changeLanguage(lang.code)}
            className={`touch-target px-2.5 py-1 text-xs font-semibold rounded-lg transition-all flex items-center justify-center ${
              isActive
                ? 'bg-teal-700 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200'
            }`}
            title={lang.label}
          >
            {compact ? lang.short : lang.label}
          </button>
        )
      })}
    </div>
  )
}
