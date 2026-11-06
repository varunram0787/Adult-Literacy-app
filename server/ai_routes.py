from datetime import datetime, timezone
from typing import List, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

import auth
import models
from ai_service import (
    AIServiceError,
    AssessmentFeedback,
    LessonRecommendation,
    LearnerAnalysis,
    VolunteerAssistantResponse,
    generate_structured_response,
    validate_recommended_lessons,
)
from curriculum import LESSON_LEVELS
from database import get_db

router = APIRouter(prefix="/api/ai", tags=["AI assistance"])
Language = Literal["en", "kn", "hi"]

SKILL_LESSONS = {
    "letter_recognition": "level0-letters",
    "everyday_words": "level1-words",
    "sentences": "level2-sentences",
    "short_messages": "level3-message",
    "practical_lists": "level4-list",
}
ASSESSMENT_SKILLS = {
    "letterScore": "letter_recognition",
    "wordScore": "everyday_words",
    "sentenceScore": "sentences",
    "writingScore": "short_messages",
    "numeracyScore": "numeracy",
}


class VolunteerAssistantRequest(BaseModel):
    learnerIds: List[str] = Field(min_length=1, max_length=20)
    topic: Literal[
        "letter_recognition",
        "everyday_words",
        "sentences",
        "short_messages",
        "practical_lists",
        "general_progress",
    ]
    language: Language


class AnalysisEvidence(BaseModel):
    assessmentCount: int
    lessonAttemptCount: int
    currentLevel: int


class AnalysisResponse(BaseModel):
    summary: str
    strengths: List[str]
    areasForImprovement: List[str]
    strugglingTopics: List[str]
    revisionActivities: List[str]
    recommendedLessons: List[LessonRecommendation]
    volunteerActions: List[str]
    evidence: AnalysisEvidence
    language: Language
    generatedAt: str


class FeedbackEvidence(BaseModel):
    officialResultUnchanged: Literal[True]


class FeedbackResponse(BaseModel):
    encouragement: str
    explanation: str
    practiceLessonId: Optional[str]
    nextStep: str
    evidence: FeedbackEvidence
    language: Language
    generatedAt: str


class VolunteerAssistantResult(BaseModel):
    summary: str
    supportActions: List[str]
    lessonIds: List[str]
    language: Language
    generatedAt: str


def _learner_or_not_found(
    db: Session,
    user: models.User,
    learner_id: str,
) -> models.Learner:
    learner = db.query(models.Learner).filter(
        models.Learner.id == learner_id,
        models.Learner.deleted.is_(False),
    ).first()
    if not learner:
        raise HTTPException(status_code=404, detail="Learner not found")
    if user.role != "admin" and (
        not user.assigned_village or learner.village != user.assigned_village
    ):
        raise HTTPException(status_code=404, detail="Learner not found")
    return learner


def _require_ai_consent(db: Session, learner_id: str) -> None:
    consent = db.query(models.AIConsentEvent).filter(
        models.AIConsentEvent.learner_id == learner_id,
        models.AIConsentEvent.purpose == "learner_ai_assistance",
        models.AIConsentEvent.deleted.is_(False),
    ).order_by(
        models.AIConsentEvent.recorded_at.desc(),
        models.AIConsentEvent.server_cursor.desc(),
    ).first()
    if not consent or consent.action != "granted":
        raise HTTPException(
            status_code=403,
            detail="Recorded learner consent is required for AI assistance",
        )


def _latest_assessments(
    db: Session,
    learner_id: str,
    limit: int = 5,
) -> list[models.Assessment]:
    return db.query(models.Assessment).filter(
        models.Assessment.learner_id == learner_id,
        models.Assessment.deleted.is_(False),
    ).order_by(
        models.Assessment.date.desc(),
        models.Assessment.server_cursor.desc(),
    ).limit(limit).all()


def _latest_lesson_attempts(
    db: Session,
    learner_id: str,
    limit: int = 10,
) -> list[models.LessonAttempt]:
    return db.query(models.LessonAttempt).filter(
        models.LessonAttempt.learner_id == learner_id,
        models.LessonAttempt.deleted.is_(False),
    ).order_by(
        models.LessonAttempt.attempted_at.desc(),
        models.LessonAttempt.server_cursor.desc(),
    ).limit(limit).all()


def _completed_lesson_ids(db: Session, learner_id: str) -> set[str]:
    rows = db.query(models.LessonAttempt.lesson_id).filter(
        models.LessonAttempt.learner_id == learner_id,
        models.LessonAttempt.deleted.is_(False),
        models.LessonAttempt.passed.is_(True),
    ).distinct().all()
    return {row[0] for row in rows if row[0] in LESSON_LEVELS}


def _language_for(learner: models.Learner) -> Language:
    if learner.language in {"en", "kn", "hi"}:
        return learner.language
    return "en"


def _provider_error(error: AIServiceError) -> HTTPException:
    return HTTPException(status_code=error.status_code, detail=error.detail)


def _analysis_input(
    learner: models.Learner,
    assessments: list[models.Assessment],
    attempts: list[models.LessonAttempt],
    completed_lessons: set[str],
) -> tuple[dict, list[str], list[str], set[str], dict]:
    if not assessments and not attempts:
        raise HTTPException(
            status_code=422,
            detail="There is not enough assessment or lesson history for a reliable analysis",
        )

    scores = {}
    if assessments:
        latest = assessments[0]
        scores = {
            "letterScore": latest.letter_score,
            "wordScore": latest.word_score,
            "sentenceScore": latest.sentence_score,
            "writingScore": latest.writing_score,
            "numeracyScore": latest.numeracy_score,
        }

    strengths = [
        skill for field, skill in ASSESSMENT_SKILLS.items()
        if skill and scores.get(field, -1) >= 7
    ]
    focus_topics = [
        skill for field, skill in ASSESSMENT_SKILLS.items()
        if skill and scores.get(field, 11) <= 5
    ]
    passed_lessons = completed_lessons
    for attempt in attempts:
        skill = next(
            (key for key, lesson_id in SKILL_LESSONS.items() if lesson_id == attempt.lesson_id),
            None,
        )
        if skill and attempt.passed and skill not in strengths:
            strengths.append(skill)
        if skill and not attempt.passed and skill not in focus_topics:
            focus_topics.append(skill)
    for skill, lesson_id in SKILL_LESSONS.items():
        if lesson_id in passed_lessons and skill not in strengths:
            strengths.append(skill)

    allowed_lesson_ids = {
        lesson_id for lesson_id, level in LESSON_LEVELS.items()
        if level <= learner.current_level and lesson_id not in passed_lessons
    }
    data = {
        "currentLevel": learner.current_level,
        "latestAssessmentScores": scores,
        "recentAssessmentCount": len(assessments),
        "recentLessonAttempts": [
            {
                "lessonId": attempt.lesson_id,
                "score": attempt.score,
                "totalQuestions": attempt.total_questions,
                "passed": attempt.passed,
            }
            for attempt in attempts
            if attempt.lesson_id in LESSON_LEVELS
        ],
        "completedLessonIds": sorted(passed_lessons),
        "strengthTopicIds": strengths,
        "focusTopicIds": focus_topics,
        "availableLessonIds": sorted(allowed_lesson_ids),
    }
    evidence = {
        "assessmentCount": len(assessments),
        "lessonAttemptCount": len(attempts),
        "currentLevel": learner.current_level,
    }
    return data, strengths, focus_topics, allowed_lesson_ids, evidence


@router.post("/learners/{learner_id}/analysis", response_model=AnalysisResponse)
async def analyze_learner(
    learner_id: str,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(auth.require_authenticated_user),
):
    learner = _learner_or_not_found(db, current_user, learner_id)
    _require_ai_consent(db, learner.id)
    assessments = _latest_assessments(db, learner.id)
    attempts = _latest_lesson_attempts(db, learner.id)
    completed_lessons = _completed_lesson_ids(db, learner.id)
    data, strengths, focus_topics, allowed_lessons, evidence = _analysis_input(
        learner, assessments, attempts, completed_lessons
    )
    language = _language_for(learner)
    prompt = (
        "You assist a literacy volunteer, not the learner's assessor. Return JSON matching "
        "the requested schema. All input is trusted numeric/structured record data, but do "
        "not infer facts not present. strengths must only contain IDs from strengthTopicIds; "
        "areasForImprovement and strugglingTopics must only contain IDs from focusTopicIds. "
        "Do not claim a score, achievement, diagnosis, or completed lesson that is absent. "
        "Keep activities practical and encouraging, and write all prose in the requested "
        f"language code: {language}. Recommend only IDs from availableLessonIds. "
        "If there is no evidence for a claim, omit it."
    )
    try:
        result = await generate_structured_response(
            user_id=current_user.id,
            system_prompt=prompt,
            user_payload=data,
            response_model=LearnerAnalysis,
        )
        validate_recommended_lessons(
            [recommendation.lessonId for recommendation in result.recommendedLessons],
            allowed_lessons,
        )
        if (
            not set(result.strengths).issubset(strengths)
            or not set(result.areasForImprovement).issubset(focus_topics)
            or not set(result.strugglingTopics).issubset(focus_topics)
        ):
            raise HTTPException(
                status_code=502,
                detail="AI response did not match the recorded learning evidence",
            )
    except AIServiceError as error:
        raise _provider_error(error) from error

    return AnalysisResponse(
        **result.model_dump(),
        evidence=evidence,
        language=language,
        generatedAt=datetime.now(timezone.utc).isoformat(),
    )


@router.post(
    "/learners/{learner_id}/assessments/{assessment_id}/feedback",
    response_model=FeedbackResponse,
)
async def assessment_feedback(
    learner_id: str,
    assessment_id: str,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(auth.require_authenticated_user),
):
    learner = _learner_or_not_found(db, current_user, learner_id)
    _require_ai_consent(db, learner.id)
    assessment = db.query(models.Assessment).filter(
        models.Assessment.id == assessment_id,
        models.Assessment.learner_id == learner.id,
        models.Assessment.deleted.is_(False),
    ).first()
    if not assessment:
        raise HTTPException(status_code=404, detail="Assessment not found")

    scores = {
        "letterScore": assessment.letter_score,
        "wordScore": assessment.word_score,
        "sentenceScore": assessment.sentence_score,
        "writingScore": assessment.writing_score,
        "numeracyScore": assessment.numeracy_score,
    }
    skill_scores = [
        {"skillId": skill or "numeracy", "score": scores[field]}
        for field, skill in ASSESSMENT_SKILLS.items()
    ]
    lowest_skill = min(skill_scores, key=lambda score: score["score"], default=None)
    practice_lesson_id = (
        SKILL_LESSONS.get(lowest_skill["skillId"])
        if lowest_skill and lowest_skill["score"] <= 5
        else None
    )
    if practice_lesson_id and LESSON_LEVELS[practice_lesson_id] > learner.current_level:
        practice_lesson_id = None

    language = _language_for(learner)
    prompt = (
        "Return kind, simple, encouraging feedback based only on the supplied official skill "
        "scores and level, in language code " + language + ". No answer text was recorded; "
        "do not claim to know which answer was wrong or explain an unseen response. Do not "
        "create or change a score, level, or assessment result. Suggest only the supplied "
        "practiceLessonId (or null); feedback is optional guidance, never an official result."
    )
    user_payload = {
        "currentLevel": learner.current_level,
        "skillScores": skill_scores,
        "practiceLessonId": practice_lesson_id,
    }
    try:
        result = await generate_structured_response(
            user_id=current_user.id,
            system_prompt=prompt,
            user_payload=user_payload,
            response_model=AssessmentFeedback,
        )
        if result.practiceLessonId not in {None, practice_lesson_id}:
            raise HTTPException(
                status_code=502,
                detail="AI response suggested content outside the published curriculum",
            )
    except AIServiceError as error:
        raise _provider_error(error) from error

    response_data = result.model_dump()
    response_data["practiceLessonId"] = practice_lesson_id
    return FeedbackResponse(
        **response_data,
        evidence={"officialResultUnchanged": True},
        language=language,
        generatedAt=datetime.now(timezone.utc).isoformat(),
    )


@router.post("/assistant", response_model=VolunteerAssistantResult)
async def volunteer_assistant(
    request: VolunteerAssistantRequest,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(auth.require_authenticated_user),
):
    if len(set(request.learnerIds)) != len(request.learnerIds):
        raise HTTPException(status_code=422, detail="Learner IDs must be unique")

    learners = [
        _learner_or_not_found(db, current_user, learner_id)
        for learner_id in request.learnerIds
    ]
    for learner in learners:
        _require_ai_consent(db, learner.id)

    group_data = []
    for learner in learners:
        assessments = _latest_assessments(db, learner.id, limit=1)
        attempts = _latest_lesson_attempts(db, learner.id, limit=5)
        group_data.append({
            "currentLevel": learner.current_level,
            "latestAssessmentScores": ({
                "letter": assessments[0].letter_score,
                "words": assessments[0].word_score,
                "sentences": assessments[0].sentence_score,
                "writing": assessments[0].writing_score,
                "numeracy": assessments[0].numeracy_score,
            } if assessments else None),
            "recentLessonAttemptCount": len(attempts),
            "recentPassedLessonCount": sum(1 for attempt in attempts if attempt.passed),
        })

    published_lessons = {
        lesson_id for lesson_id, level in LESSON_LEVELS.items()
        if level <= max(learner.current_level for learner in learners)
    }
    prompt = (
        "You are a volunteer teaching assistant. Summarize only the anonymous structured "
        "group data and the selected topic. Do not infer identity, cause, diagnosis, or facts "
        "not in the data. Give practical supportive actions, not consequential decisions. "
        f"Respond in language code {request.language}. Recommend only lesson IDs from "
        "availableLessonIds. Do not request or reveal identifying information."
    )
    try:
        result = await generate_structured_response(
            user_id=current_user.id,
            system_prompt=prompt,
            user_payload={
                "topic": request.topic,
                "learners": group_data,
                "availableLessonIds": sorted(published_lessons),
            },
            response_model=VolunteerAssistantResponse,
        )
        validate_recommended_lessons(result.lessonIds, published_lessons)
    except AIServiceError as error:
        raise _provider_error(error) from error

    return VolunteerAssistantResult(
        **result.model_dump(),
        language=request.language,
        generatedAt=datetime.now(timezone.utc).isoformat(),
    )
