import { describe, expect, it } from 'vitest'
import { curriculum } from '../data/curriculum'
import { gradeLessonAnswers } from '../services/lessonProgress'

describe('published learning curriculum', () => {
  it('provides one localized lesson for each literacy level', () => {
    expect(curriculum.map(lesson => lesson.level)).toEqual([0, 1, 2, 3, 4])
    for (const lesson of curriculum) {
      expect(Object.keys(lesson.content).sort()).toEqual(['en', 'hi', 'kn'])
      expect(lesson.content.en.questions).toHaveLength(3)
      expect(lesson.content.hi.questions.map(question => question.id)).toEqual(
        lesson.content.en.questions.map(question => question.id)
      )
      expect(lesson.content.kn.questions.map(question => question.id)).toEqual(
        lesson.content.en.questions.map(question => question.id)
      )
      for (const language of ['kn', 'hi'] as const) {
        expect(lesson.content[language].questions.map(question => question.correctOption))
          .toEqual(lesson.content.en.questions.map(question => question.correctOption))
      }
    }
  })

  it('scores only complete valid answer sets and requires two correct answers', () => {
    const lesson = curriculum[0]
    expect(gradeLessonAnswers(lesson, { q1: 0, q2: 2, q3: 0 })).toEqual({
      score: 2,
      totalQuestions: 3,
      passed: true
    })
    expect(gradeLessonAnswers(lesson, { q1: 2, q2: 0, q3: 0 })).toEqual({
      score: 0,
      totalQuestions: 3,
      passed: false
    })
    expect(() => gradeLessonAnswers(lesson, { q1: 0, q2: 2 })).toThrow(
      'Answer every question'
    )
    expect(() => gradeLessonAnswers(lesson, { q1: 0, q2: 2, q3: 5 })).toThrow(
      'valid answer'
    )
  })
})
