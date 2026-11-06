import type { CurriculumLesson } from '../data/curriculum'

export interface LessonResult {
  score: number
  totalQuestions: number
  passed: boolean
}

export function gradeLessonAnswers(
  lesson: CurriculumLesson,
  answers: Record<string, number>
): LessonResult {
  const questions = lesson.content.en.questions
  const questionIds = questions.map(question => question.id)
  if (
    Object.keys(answers).length !== questionIds.length ||
    questionIds.some(id => !Object.hasOwn(answers, id))
  ) {
    throw new Error('Answer every question before submitting this lesson.')
  }

  for (const question of questions) {
    const answer = answers[question.id]
    if (!Number.isInteger(answer) || answer < 0 || answer >= question.options.length) {
      throw new Error('Choose a valid answer for every question.')
    }
  }

  const score = questions.reduce(
    (total, question) => total + Number(answers[question.id] === question.correctOption),
    0
  )
  const totalQuestions = questions.length
  return {
    score,
    totalQuestions,
    passed: score >= Math.ceil((totalQuestions * 2) / 3)
  }
}
