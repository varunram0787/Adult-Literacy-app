import React, { useState, useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { Volume2, AlertCircle, Sparkles, CheckCircle2 } from 'lucide-react'

interface AudioCardItem {
  id: string
  symbol: string
  phonetic: string
  meaning?: string
}

export const LearnerAudioPage: React.FC = () => {
  const { t, i18n } = useTranslation()
  const currentLang = i18n.language ? i18n.language.split('-')[0] : 'kn'

  const [activeCategory, setActiveCategory] = useState<'letters' | 'words' | 'numbers'>('letters')
  const [voiceAvailable, setVoiceAvailable] = useState<boolean>(true)
  const [activeCardId, setActiveCardId] = useState<string | null>(null)

  // Map language to BCP 47 code
  const langCodeMap: Record<string, string> = {
    kn: 'kn-IN',
    hi: 'hi-IN',
    en: 'en-US'
  }

  // Detect voice availability via Web Speech API
  useEffect(() => {
    if (!('speechSynthesis' in window)) {
      setVoiceAvailable(false)
      return
    }

    const checkVoices = () => {
      const targetLang = langCodeMap[currentLang] || 'en-US'
      const voices = window.speechSynthesis.getVoices()
      const matchingVoice = voices.find(v => v.lang.startsWith(targetLang.split('-')[0]))
      setVoiceAvailable(!!matchingVoice)
    }

    checkVoices()
    window.speechSynthesis.onvoiceschanged = checkVoices
  }, [currentLang])

  // Card Content Data sets for Kannada, Hindi, and English
  const contentSets: Record<string, { letters: AudioCardItem[]; words: AudioCardItem[]; numbers: AudioCardItem[] }> = {
    kn: {
      letters: [
        { id: 'kn-1', symbol: 'ಅ', phonetic: 'a', meaning: 'Akshara' },
        { id: 'kn-2', symbol: 'ಆ', phonetic: 'aa', meaning: 'Aane (Elephant)' },
        { id: 'kn-3', symbol: 'ಇ', phonetic: 'i', meaning: 'Ili (Rat)' },
        { id: 'kn-4', symbol: 'ಈ', phonetic: 'ee', meaning: 'Eeshwara' },
        { id: 'kn-5', symbol: 'ಉ', phonetic: 'u', meaning: 'Unga (Ring)' },
        { id: 'kn-6', symbol: 'ಊ', phonetic: 'oo', meaning: 'Oota (Meal)' },
        { id: 'kn-7', symbol: 'ಕ', phonetic: 'ka', meaning: 'Kamala (Lotus)' },
        { id: 'kn-8', symbol: 'ಖ', phonetic: 'kha', meaning: 'Khadga (Sword)' },
        { id: 'kn-9', symbol: 'ಗ', phonetic: 'ga', meaning: 'Gante (Bell)' },
        { id: 'kn-10', symbol: 'ಘ', phonetic: 'gha', meaning: 'Ghata (Pot)' },
        { id: 'kn-11', symbol: 'ಚ', phonetic: 'cha', meaning: 'Chakora' },
        { id: 'kn-12', symbol: 'ಜ', phonetic: 'ja', meaning: 'Jala (Water)' }
      ],
      words: [
        { id: 'kn-w1', symbol: 'ಮನೆ', phonetic: 'Mane', meaning: 'House' },
        { id: 'kn-w2', symbol: 'ನೀರು', phonetic: 'Neeru', meaning: 'Water' },
        { id: 'kn-w3', symbol: 'ಶಾಲೆ', phonetic: 'Shaale', meaning: 'School' },
        { id: 'kn-w4', symbol: 'ಪುಸ್ತಕ', phonetic: 'Pustaka', meaning: 'Book' },
        { id: 'kn-w5', symbol: 'ಊಟ', phonetic: 'Oota', meaning: 'Meal' },
        { id: 'kn-w6', symbol: 'ಗ್ರಾಮ', phonetic: 'Graama', meaning: 'Village' }
      ],
      numbers: [
        { id: 'kn-n1', symbol: '೧', phonetic: 'Ondu', meaning: '1' },
        { id: 'kn-n2', symbol: '೨', phonetic: 'Eradu', meaning: '2' },
        { id: 'kn-n3', symbol: '೩', phonetic: 'Mooru', meaning: '3' },
        { id: 'kn-n4', symbol: '೪', phonetic: 'Naalku', meaning: '4' },
        { id: 'kn-n5', symbol: '೫', phonetic: 'Aidu', meaning: '5' },
        { id: 'kn-n6', symbol: '೬', phonetic: 'Aaru', meaning: '6' }
      ]
    },
    hi: {
      letters: [
        { id: 'hi-1', symbol: 'अ', phonetic: 'a', meaning: 'Anar (Pomegranate)' },
        { id: 'hi-2', symbol: 'आ', phonetic: 'aa', meaning: 'Aam (Mango)' },
        { id: 'hi-3', symbol: 'इ', phonetic: 'i', meaning: 'Imli (Tamarind)' },
        { id: 'hi-4', symbol: 'ई', phonetic: 'ee', meaning: 'Eekh (Sugarcane)' },
        { id: 'hi-5', symbol: 'उ', phonetic: 'u', meaning: 'Ullu (Owl)' },
        { id: 'hi-6', symbol: 'ऊ', phonetic: 'oo', meaning: 'Oon (Wool)' },
        { id: 'hi-7', symbol: 'क', phonetic: 'ka', meaning: 'Kamal (Lotus)' },
        { id: 'hi-8', symbol: 'ख', phonetic: 'kha', meaning: 'Khargosh (Rabbit)' },
        { id: 'hi-9', symbol: 'ग', phonetic: 'ga', meaning: 'Gamla (Pot)' },
        { id: 'hi-10', symbol: 'घ', phonetic: 'gha', meaning: 'Ghar (House)' },
        { id: 'hi-11', symbol: 'च', phonetic: 'cha', meaning: 'Chammach (Spoon)' },
        { id: 'hi-12', symbol: 'ज', phonetic: 'ja', meaning: 'Jal (Water)' }
      ],
      words: [
        { id: 'hi-w1', symbol: 'घर', phonetic: 'Ghar', meaning: 'House' },
        { id: 'hi-w2', symbol: 'पानी', phonetic: 'Paani', meaning: 'Water' },
        { id: 'hi-w3', symbol: 'स्कूल', phonetic: 'School', meaning: 'School' },
        { id: 'hi-w4', symbol: 'किताब', phonetic: 'Kitaab', meaning: 'Book' },
        { id: 'hi-w5', symbol: 'गाँव', phonetic: 'Gaanv', meaning: 'Village' },
        { id: 'hi-w6', symbol: 'रोटी', phonetic: 'Roti', meaning: 'Bread' }
      ],
      numbers: [
        { id: 'hi-n1', symbol: '१', phonetic: 'Ek', meaning: '1' },
        { id: 'hi-n2', symbol: '२', phonetic: 'Do', meaning: '2' },
        { id: 'hi-n3', symbol: '३', phonetic: 'Teen', meaning: '3' },
        { id: 'hi-n4', symbol: '४', phonetic: 'Chaar', meaning: '4' },
        { id: 'hi-n5', symbol: '५', phonetic: 'Paanch', meaning: '5' },
        { id: 'hi-n6', symbol: '६', phonetic: 'Chhah', meaning: '6' }
      ]
    },
    en: {
      letters: [
        { id: 'en-1', symbol: 'A', phonetic: 'ay', meaning: 'Apple' },
        { id: 'en-2', symbol: 'B', phonetic: 'bee', meaning: 'Book' },
        { id: 'en-3', symbol: 'C', phonetic: 'see', meaning: 'Cat' },
        { id: 'en-4', symbol: 'D', phonetic: 'dee', meaning: 'Door' },
        { id: 'en-5', symbol: 'E', phonetic: 'ee', meaning: 'Earth' },
        { id: 'en-6', symbol: 'F', phonetic: 'ef', meaning: 'Farm' },
        { id: 'en-7', symbol: 'G', phonetic: 'jee', meaning: 'Grain' },
        { id: 'en-8', symbol: 'H', phonetic: 'aych', meaning: 'Home' },
        { id: 'en-9', symbol: 'I', phonetic: 'eye', meaning: 'Ink' },
        { id: 'en-10', symbol: 'J', phonetic: 'jay', meaning: 'Jug' },
        { id: 'en-11', symbol: 'K', phonetic: 'kay', meaning: 'Kite' },
        { id: 'en-12', symbol: 'L', phonetic: 'el', meaning: 'Light' }
      ],
      words: [
        { id: 'en-w1', symbol: 'Home', phonetic: 'hohm', meaning: 'House' },
        { id: 'en-w2', symbol: 'Water', phonetic: 'wah-ter', meaning: 'Liquid' },
        { id: 'en-w3', symbol: 'School', phonetic: 'skool', meaning: 'Education' },
        { id: 'en-w4', symbol: 'Book', phonetic: 'buuk', meaning: 'Reading' },
        { id: 'en-w5', symbol: 'Learn', phonetic: 'lurn', meaning: 'Grow' },
        { id: 'en-w6', symbol: 'Village', phonetic: 'vil-ij', meaning: 'Community' }
      ],
      numbers: [
        { id: 'en-n1', symbol: '1', phonetic: 'One', meaning: 'One' },
        { id: 'en-n2', symbol: '2', phonetic: 'Two', meaning: 'Two' },
        { id: 'en-n3', symbol: '3', phonetic: 'Three', meaning: 'Three' },
        { id: 'en-n4', symbol: '4', phonetic: 'Four', meaning: 'Four' },
        { id: 'en-n5', symbol: '5', phonetic: 'Five', meaning: 'Five' },
        { id: 'en-n6', symbol: '6', phonetic: 'Six', meaning: 'Six' }
      ]
    }
  }

  const items = contentSets[currentLang]?.[activeCategory] || contentSets['en'][activeCategory]

  const speakItem = (item: AudioCardItem) => {
    setActiveCardId(item.id)

    if ('speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel() // clear queue
        const targetLang = langCodeMap[currentLang] || 'en-US'
        const utterance = new SpeechSynthesisUtterance(item.symbol)
        utterance.lang = targetLang
        utterance.rate = 0.85 // slightly slower for adult literacy learners

        const voices = window.speechSynthesis.getVoices()
        const voice = voices.find(v => v.lang.startsWith(targetLang.split('-')[0]))
        if (voice) {
          utterance.voice = voice
        }

        utterance.onend = () => {
          setTimeout(() => setActiveCardId(null), 300)
        }
        utterance.onerror = () => {
          setActiveCardId(null)
        }

        window.speechSynthesis.speak(utterance)
      } catch {
        // Fallback gracefully without crash
        setActiveCardId(null)
      }
    } else {
      setTimeout(() => setActiveCardId(null), 500)
    }
  }

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      {/* Handover Header */}
      <div className="bg-gradient-to-r from-teal-700 to-teal-800 text-white rounded-3xl p-5 sm:p-6 shadow-md">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-white/20 text-white mb-2">
              <Sparkles className="w-3.5 h-3.5 text-yellow-300" />
              <span>Learner Handover Mode</span>
            </div>
            <h2 className="text-2xl sm:text-3xl font-extrabold leading-tight">
              {t('learnerMode.title')}
            </h2>
            <p className="text-xs sm:text-sm text-teal-100 mt-1">
              {t('learnerMode.subtitle')}
            </p>
          </div>

          <div className="bg-white/10 p-2 rounded-2xl border border-white/20">
            <span className="text-xs font-semibold block text-center mb-1 text-teal-100">
              Change Language:
            </span>
            <div className="flex gap-1">
              {['kn', 'hi', 'en'].map(code => (
                <button
                  key={code}
                  type="button"
                  onClick={() => i18n.changeLanguage(code)}
                  className={`touch-target px-3 py-1.5 rounded-xl text-xs font-extrabold transition-all cursor-pointer ${
                    currentLang === code
                      ? 'bg-white text-teal-900 shadow-sm'
                      : 'text-white hover:bg-white/20'
                  }`}
                >
                  {code === 'kn' ? 'ಕನ್ನಡ' : code === 'hi' ? 'हिन्दी' : 'English'}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Voice Missing Fallback Alert */}
      {!voiceAvailable && (
        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-300 text-amber-900 text-xs sm:text-sm flex items-start gap-3">
          <AlertCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <span className="font-bold block mb-0.5">Audio Engine Notice</span>
            <span>{t('learnerMode.voiceMissingWarning')}</span>
          </div>
        </div>
      )}

      {/* Category Tabs (Letters, Words, Numbers) */}
      <div className="grid grid-cols-3 gap-2 bg-slate-200/70 p-1.5 rounded-2xl">
        <button
          type="button"
          onClick={() => setActiveCategory('letters')}
          className={`touch-target py-3 px-2 rounded-xl text-xs sm:text-sm font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
            activeCategory === 'letters'
              ? 'bg-white text-teal-800 shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <span>{t('learnerMode.letters')}</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveCategory('words')}
          className={`touch-target py-3 px-2 rounded-xl text-xs sm:text-sm font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
            activeCategory === 'words'
              ? 'bg-white text-teal-800 shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <span>{t('learnerMode.words')}</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveCategory('numbers')}
          className={`touch-target py-3 px-2 rounded-xl text-xs sm:text-sm font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
            activeCategory === 'numbers'
              ? 'bg-white text-teal-800 shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <span>{t('learnerMode.numbers')}</span>
        </button>
      </div>

      <div className="text-center text-xs font-semibold text-slate-500">
        👆 {t('learnerMode.tapToHear')}
      </div>

      {/* Big Audio Cards Grid (Touch targets 100px+ with high contrast) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
        {items.map(item => {
          const isActive = activeCardId === item.id

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => speakItem(item)}
              className={`touch-target min-h-[140px] p-4 rounded-3xl border-2 transition-all flex flex-col items-center justify-between shadow-xs select-none cursor-pointer ${
                isActive
                  ? 'bg-teal-700 text-white border-teal-800 scale-105 shadow-xl ring-4 ring-teal-200'
                  : 'bg-white text-slate-900 border-slate-200 hover:border-teal-500 hover:shadow-md'
              }`}
            >
              <div className="w-full flex justify-end">
                <Volume2 className={`w-5 h-5 ${isActive ? 'text-yellow-300 animate-bounce' : 'text-slate-400'}`} />
              </div>

              {/* Big glyph font */}
              <div className="text-4xl sm:text-5xl font-black py-2 tracking-wide">
                {item.symbol}
              </div>

              <div className="text-center">
                <span className={`text-xs font-bold ${isActive ? 'text-teal-100' : 'text-slate-600'}`}>
                  {item.phonetic}
                </span>
                {item.meaning && (
                  <span className={`block text-[10px] ${isActive ? 'text-teal-200' : 'text-slate-400'}`}>
                    ({item.meaning})
                  </span>
                )}
              </div>
            </button>
          )
        })}
      </div>

      {/* Completion Banner */}
      <div className="p-4 rounded-2xl bg-teal-50 border border-teal-200 text-teal-900 text-center flex items-center justify-center gap-2 font-bold text-sm">
        <CheckCircle2 className="w-5 h-5 text-teal-700" />
        <span>{t('learnerMode.practiceDone')}</span>
      </div>
    </div>
  )
}
