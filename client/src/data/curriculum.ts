import type { LiteracyLevel } from '../types'

export type CurriculumLanguage = 'en' | 'kn' | 'hi'

export interface LessonQuestion {
  id: string
  prompt: string
  options: string[]
  correctOption: number
}

export interface LessonContent {
  title: string
  objective: string
  guidance: string[]
  examples: string[]
  questions: LessonQuestion[]
}

export interface CurriculumLesson {
  id: string
  level: LiteracyLevel
  content: Record<CurriculumLanguage, LessonContent>
}

export const curriculum: CurriculumLesson[] = [
  {
    id: 'level0-letters',
    level: 0,
    content: {
      en: {
        title: 'Find letters in familiar words',
        objective: 'Recognize the first letter in familiar words.',
        guidance: [
          'Look at a word from left to right. Find its first letter.',
          'Say the letter name, then say the word slowly.'
        ],
        examples: ['M starts Mango.', 'R starts Rice.', 'B starts Bus.'],
        questions: [
          { id: 'q1', prompt: 'Which word starts with M?', options: ['Mango', 'Water', 'Rice'], correctOption: 0 },
          { id: 'q2', prompt: 'Which word starts with R?', options: ['Milk', 'Home', 'Rice'], correctOption: 2 },
          { id: 'q3', prompt: 'What is the first letter in BUS?', options: ['S', 'B', 'U'], correctOption: 1 }
        ]
      },
      kn: {
        title: 'ಪರಿಚಿತ ಪದಗಳಲ್ಲಿ ಅಕ್ಷರಗಳನ್ನು ಗುರುತಿಸಿ',
        objective: 'ಪರಿಚಿತ ಪದದ ಮೊದಲ ಅಕ್ಷರವನ್ನು ಗುರುತಿಸಿ.',
        guidance: [
          'ಪದವನ್ನು ಎಡದಿಂದ ಬಲಕ್ಕೆ ನೋಡಿ. ಅದರ ಮೊದಲ ಅಕ್ಷರವನ್ನು ಹುಡುಕಿ.',
          'ಅಕ್ಷರದ ಹೆಸರನ್ನು ಹೇಳಿ, ನಂತರ ಪದವನ್ನು ನಿಧಾನವಾಗಿ ಹೇಳಿ.'
        ],
        examples: ['ಮನೆ ಪದವು ಮ ಅಕ್ಷರದಿಂದ ಆರಂಭವಾಗುತ್ತದೆ.', 'ನೀರು ಪದವು ನ ಅಕ್ಷರದಿಂದ ಆರಂಭವಾಗುತ್ತದೆ.', 'ಊಟ ಪದವು ಊ ಅಕ್ಷರದಿಂದ ಆರಂಭವಾಗುತ್ತದೆ.'],
        questions: [
          { id: 'q1', prompt: 'ಮ ಅಕ್ಷರದಿಂದ ಆರಂಭವಾಗುವ ಪದ ಯಾವುದು?', options: ['ಮನೆ', 'ನೀರು', 'ಊಟ'], correctOption: 0 },
          { id: 'q2', prompt: 'ನ ಅಕ್ಷರದಿಂದ ಆರಂಭವಾಗುವ ಪದ ಯಾವುದು?', options: ['ಮನೆ', 'ಊಟ', 'ನೀರು'], correctOption: 2 },
          { id: 'q3', prompt: 'ಮನೆ ಪದದ ಮೊದಲ ಅಕ್ಷರ ಯಾವುದು?', options: ['ನ', 'ಮ', 'ಊ'], correctOption: 1 }
        ]
      },
      hi: {
        title: 'जाने-पहचाने शब्दों में अक्षर पहचानें',
        objective: 'जाने-पहचाने शब्द का पहला अक्षर पहचानें।',
        guidance: [
          'शब्द को बाएँ से दाएँ देखें और उसका पहला अक्षर खोजें।',
          'पहले अक्षर का नाम बोलें, फिर शब्द धीरे-धीरे बोलें।'
        ],
        examples: ['घर का पहला अक्षर घ है।', 'पानी का पहला अक्षर प है।', 'रोटी का पहला अक्षर र है।'],
        questions: [
          { id: 'q1', prompt: 'किस शब्द का पहला अक्षर घ है?', options: ['घर', 'पानी', 'रोटी'], correctOption: 0 },
          { id: 'q2', prompt: 'किस शब्द का पहला अक्षर प है?', options: ['रोटी', 'घर', 'पानी'], correctOption: 2 },
          { id: 'q3', prompt: 'घर का पहला अक्षर कौन-सा है?', options: ['प', 'घ', 'र'], correctOption: 1 }
        ]
      }
    }
  },
  {
    id: 'level1-words',
    level: 1,
    content: {
      en: {
        title: 'Read useful everyday words',
        objective: 'Read familiar words by joining their sounds.',
        guidance: [
          'Point to each letter and say its sound.',
          'Join the sounds, then read the whole word again.'
        ],
        examples: ['W-A-T-E-R: water.', 'H-O-M-E: home.', 'M-E-A-L: meal.'],
        questions: [
          { id: 'q1', prompt: 'Which word means the drink we get from a tap?', options: ['Water', 'Home', 'Meal'], correctOption: 0 },
          { id: 'q2', prompt: 'Which word means the place where a family lives?', options: ['Water', 'Home', 'Meal'], correctOption: 1 },
          { id: 'q3', prompt: 'Which word means a place where a family lives?', options: ['Meal', 'Water', 'Home'], correctOption: 2 }
        ]
      },
      kn: {
        title: 'ದಿನನಿತ್ಯದ ಉಪಯುಕ್ತ ಪದಗಳನ್ನು ಓದಿ',
        objective: 'ಪರಿಚಿತ ಅಕ್ಷರಗಳ ಧ್ವನಿಗಳನ್ನು ಸೇರಿಸಿ ಪದಗಳನ್ನು ಓದಿ.',
        guidance: [
          'ಪ್ರತಿ ಅಕ್ಷರವನ್ನು ತೋರಿಸಿ ಅದರ ಧ್ವನಿಯನ್ನು ಹೇಳಿ.',
          'ಧ್ವನಿಗಳನ್ನು ಸೇರಿಸಿ, ನಂತರ ಪೂರ್ಣ ಪದವನ್ನು ಮತ್ತೆ ಓದಿ.'
        ],
        examples: ['ನೀರು: ಕುಡಿಯುವ ನೀರು.', 'ಮನೆ: ಕುಟುಂಬ ವಾಸಿಸುವ ಸ್ಥಳ.', 'ಊಟ: ನಾವು ತಿನ್ನುವ ಆಹಾರ.'],
        questions: [
          { id: 'q1', prompt: 'ಕುಡಿಯಲು ಬಳಸುವ ಪದ ಯಾವುದು?', options: ['ನೀರು', 'ಮನೆ', 'ಊಟ'], correctOption: 0 },
          { id: 'q2', prompt: 'ಕುಟುಂಬ ವಾಸಿಸುವ ಸ್ಥಳ ಯಾವುದು?', options: ['ನೀರು', 'ಮನೆ', 'ಊಟ'], correctOption: 1 },
          { id: 'q3', prompt: 'ನಾವು ತಿನ್ನುವ ಆಹಾರವನ್ನು ಏನೆಂದು ಕರೆಯುತ್ತೇವೆ?', options: ['ಮನೆ', 'ನೀರು', 'ಊಟ'], correctOption: 2 }
        ]
      },
      hi: {
        title: 'रोज़मर्रा के उपयोगी शब्द पढ़ें',
        objective: 'पहचाने हुए अक्षरों की ध्वनियाँ जोड़कर शब्द पढ़ें।',
        guidance: [
          'हर अक्षर की ओर इशारा करके उसकी ध्वनि बोलें।',
          'ध्वनियों को जोड़ें और फिर पूरा शब्द दोबारा पढ़ें।'
        ],
        examples: ['पानी: पीने का पानी।', 'घर: जहाँ परिवार रहता है।', 'खाना: जो हम खाते हैं।'],
        questions: [
          { id: 'q1', prompt: 'पीने के लिए कौन-सा शब्द है?', options: ['पानी', 'घर', 'खाना'], correctOption: 0 },
          { id: 'q2', prompt: 'परिवार कहाँ रहता है?', options: ['पानी', 'घर', 'खाना'], correctOption: 1 },
          { id: 'q3', prompt: 'हम जो खाते हैं उसे क्या कहते हैं?', options: ['घर', 'पानी', 'खाना'], correctOption: 2 }
        ]
      }
    }
  },
  {
    id: 'level2-sentences',
    level: 2,
    content: {
      en: {
        title: 'Read a short sentence',
        objective: 'Read a simple sentence and find who does what.',
        guidance: [
          'Read each word in order. Pause briefly at the end.',
          'Ask: who is in the sentence, and what are they doing?'
        ],
        examples: ['Rani drinks water.', 'Ravi reads a book.', 'Meena walks home.'],
        questions: [
          { id: 'q1', prompt: 'In “Rani drinks water,” who drinks?', options: ['Rani', 'Ravi', 'Meena'], correctOption: 0 },
          { id: 'q2', prompt: 'What does Rani drink?', options: ['Milk', 'Water', 'Tea'], correctOption: 1 },
          { id: 'q3', prompt: 'Which sentence says Ravi reads?', options: ['Meena walks home.', 'Rani drinks water.', 'Ravi reads a book.'], correctOption: 2 }
        ]
      },
      kn: {
        title: 'ಚಿಕ್ಕ ವಾಕ್ಯವನ್ನು ಓದಿ',
        objective: 'ಸರಳ ವಾಕ್ಯ ಓದಿ ಯಾರು ಏನು ಮಾಡುತ್ತಾರೆ ಎಂದು ತಿಳಿಯಿರಿ.',
        guidance: [
          'ಪ್ರತಿ ಪದವನ್ನು ಕ್ರಮವಾಗಿ ಓದಿ. ವಾಕ್ಯದ ಕೊನೆಯಲ್ಲಿ ಸ್ವಲ್ಪ ವಿರಾಮ ನೀಡಿ.',
          'ವಾಕ್ಯದಲ್ಲಿ ಯಾರು ಇದ್ದಾರೆ ಮತ್ತು ಅವರು ಏನು ಮಾಡುತ್ತಿದ್ದಾರೆ ಎಂದು ಕೇಳಿ.'
        ],
        examples: ['ರಾಣಿ ನೀರು ಕುಡಿಯುತ್ತಾಳೆ.', 'ರವಿ ಪುಸ್ತಕ ಓದುತ್ತಾನೆ.', 'ಮೀನಾ ಮನೆಗೆ ನಡೆಯುತ್ತಾಳೆ.'],
        questions: [
          { id: 'q1', prompt: '“ರಾಣಿ ನೀರು ಕುಡಿಯುತ್ತಾಳೆ” ಎಂಬ ವಾಕ್ಯದಲ್ಲಿ ಯಾರು ಕುಡಿಯುತ್ತಾರೆ?', options: ['ರಾಣಿ', 'ರವಿ', 'ಮೀನಾ'], correctOption: 0 },
          { id: 'q2', prompt: 'ರಾಣಿ ಏನು ಕುಡಿಯುತ್ತಾಳೆ?', options: ['ಹಾಲು', 'ನೀರು', 'ಚಹಾ'], correctOption: 1 },
          { id: 'q3', prompt: 'ರವಿ ಓದುತ್ತಾನೆ ಎಂದು ಹೇಳುವ ವಾಕ್ಯ ಯಾವುದು?', options: ['ಮೀನಾ ಮನೆಗೆ ನಡೆಯುತ್ತಾಳೆ.', 'ರಾಣಿ ನೀರು ಕುಡಿಯುತ್ತಾಳೆ.', 'ರವಿ ಪುಸ್ತಕ ಓದುತ್ತಾನೆ.'], correctOption: 2 }
        ]
      },
      hi: {
        title: 'एक छोटा वाक्य पढ़ें',
        objective: 'सरल वाक्य पढ़कर समझें कि कौन क्या करता है।',
        guidance: [
          'हर शब्द को क्रम से पढ़ें और वाक्य के अंत में थोड़ा रुकें।',
          'पूछें: वाक्य में कौन है और वह क्या कर रहा है?'
        ],
        examples: ['रानी पानी पीती है।', 'रवि किताब पढ़ता है।', 'मीना घर जाती है।'],
        questions: [
          { id: 'q1', prompt: '“रानी पानी पीती है” में कौन पीता है?', options: ['रानी', 'रवि', 'मीना'], correctOption: 0 },
          { id: 'q2', prompt: 'रानी क्या पीती है?', options: ['दूध', 'पानी', 'चाय'], correctOption: 1 },
          { id: 'q3', prompt: 'कौन-सा वाक्य बताता है कि रवि पढ़ता है?', options: ['मीना घर जाती है।', 'रानी पानी पीती है।', 'रवि किताब पढ़ता है।'], correctOption: 2 }
        ]
      }
    }
  },
  {
    id: 'level3-message',
    level: 3,
    content: {
      en: {
        title: 'Read a useful class message',
        objective: 'Find time and action details in a short message.',
        guidance: [
          'Read the whole message once.',
          'Read it again and look for the time and the action word.'
        ],
        examples: ['Class starts at 9. Bring your book.', 'The meeting is on Monday.', 'Write your name on the form.'],
        questions: [
          { id: 'q1', prompt: '“Class starts at 9. Bring your book.” What time does class start?', options: ['9', '7', '10'], correctOption: 0 },
          { id: 'q2', prompt: 'What should you bring?', options: ['A cup', 'A book', 'A key'], correctOption: 1 },
          { id: 'q3', prompt: 'Which instruction asks you to write?', options: ['Bring your book.', 'Class starts at 9.', 'Write your name on the form.'], correctOption: 2 }
        ]
      },
      kn: {
        title: 'ತರಗತಿಯ ಸಂದೇಶವನ್ನು ಓದಿ',
        objective: 'ಚಿಕ್ಕ ಸಂದೇಶದಲ್ಲಿನ ಸಮಯ ಮತ್ತು ಕೆಲಸದ ವಿವರಗಳನ್ನು ಹುಡುಕಿ.',
        guidance: [
          'ಸಂದೇಶವನ್ನು ಮೊದಲಿಗೆ ಸಂಪೂರ್ಣವಾಗಿ ಓದಿ.',
          'ಮತ್ತೆ ಓದಿ, ಸಮಯ ಮತ್ತು ಕೆಲಸವನ್ನು ಸೂಚಿಸುವ ಪದವನ್ನು ಹುಡುಕಿ.'
        ],
        examples: ['ತರಗತಿ 9 ಗಂಟೆಗೆ ಆರಂಭವಾಗುತ್ತದೆ. ನಿಮ್ಮ ಪುಸ್ತಕ ತರಿ.', 'ಸಭೆ ಸೋಮವಾರ ಇದೆ.', 'ನಮೂನೆಯಲ್ಲಿ ನಿಮ್ಮ ಹೆಸರನ್ನು ಬರೆಯಿರಿ.'],
        questions: [
          { id: 'q1', prompt: 'ತರಗತಿ ಯಾವ ಸಮಯಕ್ಕೆ ಆರಂಭವಾಗುತ್ತದೆ?', options: ['9 ಗಂಟೆಗೆ', '7 ಗಂಟೆಗೆ', '10 ಗಂಟೆಗೆ'], correctOption: 0 },
          { id: 'q2', prompt: 'ನೀವು ಏನನ್ನು ತರಬೇಕು?', options: ['ಕಪ್', 'ಪುಸ್ತಕ', 'ಕೀಲಿ'], correctOption: 1 },
          { id: 'q3', prompt: 'ಬರೆಯಲು ಹೇಳುವ ಸೂಚನೆ ಯಾವುದು?', options: ['ಪುಸ್ತಕ ತರಿ.', 'ತರಗತಿ 9 ಗಂಟೆಗೆ ಆರಂಭವಾಗುತ್ತದೆ.', 'ನಮೂನೆಯಲ್ಲಿ ನಿಮ್ಮ ಹೆಸರನ್ನು ಬರೆಯಿರಿ.'], correctOption: 2 }
        ]
      },
      hi: {
        title: 'कक्षा का छोटा संदेश पढ़ें',
        objective: 'छोटे संदेश में समय और काम की जानकारी खोजें।',
        guidance: [
          'संदेश को एक बार पूरा पढ़ें।',
          'फिर से पढ़कर समय और काम बताने वाला शब्द खोजें।'
        ],
        examples: ['कक्षा 9 बजे शुरू होती है। अपनी किताब लाएँ।', 'बैठक सोमवार को है।', 'फॉर्म पर अपना नाम लिखें।'],
        questions: [
          { id: 'q1', prompt: 'कक्षा कितने बजे शुरू होती है?', options: ['9 बजे', '7 बजे', '10 बजे'], correctOption: 0 },
          { id: 'q2', prompt: 'आपको क्या लाना चाहिए?', options: ['कप', 'किताब', 'चाबी'], correctOption: 1 },
          { id: 'q3', prompt: 'कौन-सा निर्देश लिखने को कहता है?', options: ['अपनी किताब लाएँ।', 'कक्षा 9 बजे शुरू होती है।', 'फॉर्म पर अपना नाम लिखें।'], correctOption: 2 }
        ]
      }
    }
  },
  {
    id: 'level4-list',
    level: 4,
    content: {
      en: {
        title: 'Read a simple shopping list',
        objective: 'Read a short list and find quantities.',
        guidance: [
          'Read each item and its number.',
          'Match the number to the correct item before answering.'
        ],
        examples: ['Rice: 2 kg', 'Oil: 1 litre', 'Soap: 3 bars'],
        questions: [
          { id: 'q1', prompt: 'How much rice is on the list?', options: ['2 kg', '1 kg', '3 kg'], correctOption: 0 },
          { id: 'q2', prompt: 'How much oil is on the list?', options: ['2 litres', '1 litre', '3 litres'], correctOption: 1 },
          { id: 'q3', prompt: 'How many different items are listed?', options: ['1', '3', '2'], correctOption: 2 }
        ]
      },
      kn: {
        title: 'ಸರಳ ಖರೀದಿ ಪಟ್ಟಿಯನ್ನು ಓದಿ',
        objective: 'ಚಿಕ್ಕ ಪಟ್ಟಿಯನ್ನು ಓದಿ ಪ್ರಮಾಣಗಳನ್ನು ಗುರುತಿಸಿ.',
        guidance: [
          'ಪ್ರತಿ ವಸ್ತು ಮತ್ತು ಅದರ ಸಂಖ್ಯೆಯನ್ನು ಓದಿ.',
          'ಉತ್ತರಿಸುವ ಮೊದಲು ಸಂಖ್ಯೆಯನ್ನು ಸರಿಯಾದ ವಸ್ತುವಿಗೆ ಹೊಂದಿಸಿ.'
        ],
        examples: ['ಅಕ್ಕಿ: 2 ಕೆಜಿ', 'ಎಣ್ಣೆ: 1 ಲೀಟರ್', 'ಸಾಬೂನು: 3 ತುಂಡುಗಳು'],
        questions: [
          { id: 'q1', prompt: 'ಪಟ್ಟಿಯಲ್ಲಿ ಅಕ್ಕಿ ಎಷ್ಟು ಇದೆ?', options: ['2 ಕೆಜಿ', '1 ಕೆಜಿ', '3 ಕೆಜಿ'], correctOption: 0 },
          { id: 'q2', prompt: 'ಪಟ್ಟಿಯಲ್ಲಿ ಎಣ್ಣೆ ಎಷ್ಟು ಇದೆ?', options: ['2 ಲೀಟರ್', '1 ಲೀಟರ್', '3 ಲೀಟರ್'], correctOption: 1 },
          { id: 'q3', prompt: 'ಪಟ್ಟಿಯಲ್ಲಿ ಎಷ್ಟು ಬಗೆಯ ವಸ್ತುಗಳಿವೆ?', options: ['1', '3', '2'], correctOption: 2 }
        ]
      },
      hi: {
        title: 'साधारण खरीदारी सूची पढ़ें',
        objective: 'छोटी सूची पढ़कर मात्रा पहचानें।',
        guidance: [
          'हर सामान और उसकी संख्या पढ़ें।',
          'उत्तर देने से पहले संख्या को सही सामान से मिलाएँ।'
        ],
        examples: ['चावल: 2 किलो', 'तेल: 1 लीटर', 'साबुन: 3 टिकिया'],
        questions: [
          { id: 'q1', prompt: 'सूची में चावल कितना है?', options: ['2 किलो', '1 किलो', '3 किलो'], correctOption: 0 },
          { id: 'q2', prompt: 'सूची में तेल कितना है?', options: ['2 लीटर', '1 लीटर', '3 लीटर'], correctOption: 1 },
          { id: 'q3', prompt: 'सूची में कितनी अलग-अलग चीज़ें हैं?', options: ['1', '3', '2'], correctOption: 2 }
        ]
      }
    }
  }
]

export function getCurriculumLanguage(language: string | undefined): CurriculumLanguage {
  const code = language?.split('-')[0]
  return code === 'kn' || code === 'hi' ? code : 'en'
}
