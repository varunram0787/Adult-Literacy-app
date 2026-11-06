from typing import Dict

CURRICULUM_ANSWER_KEYS: Dict[str, Dict[str, int]] = {
    "level0-letters": {"q1": 0, "q2": 2, "q3": 1},
    "level1-words": {"q1": 0, "q2": 1, "q3": 2},
    "level2-sentences": {"q1": 0, "q2": 1, "q3": 2},
    "level3-message": {"q1": 0, "q2": 1, "q3": 2},
    "level4-list": {"q1": 0, "q2": 1, "q3": 2},
}

LESSON_LEVELS = {
    "level0-letters": 0,
    "level1-words": 1,
    "level2-sentences": 2,
    "level3-message": 3,
    "level4-list": 4,
}


def grade_lesson_attempt(lesson_id: str, answers: Dict[str, int]) -> tuple[int, int, bool]:
    answer_key = CURRICULUM_ANSWER_KEYS.get(lesson_id)
    if answer_key is None or set(answers) != set(answer_key):
        raise ValueError("Lesson or answer set is not part of the published curriculum")
    if any(type(answer) is not int or answer not in range(3) for answer in answers.values()):
        raise ValueError("Lesson answers must be valid option numbers")

    total_questions = len(answer_key)
    score = sum(answers[question_id] == expected for question_id, expected in answer_key.items())
    return score, total_questions, score >= 2
