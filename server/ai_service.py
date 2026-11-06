import json
import os
import threading
import time
from collections import defaultdict, deque
from typing import Dict, List, Optional, Type, TypeVar

import httpx
from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator

T = TypeVar("T", bound=BaseModel)

REQUEST_TIMEOUT_SECONDS = 12.0
MAX_PROMPT_CHARACTERS = 12000
_request_times: Dict[str, deque[float]] = defaultdict(deque)
_request_lock = threading.Lock()


class AIServiceError(Exception):
    status_code = 503
    detail = "AI assistance is currently unavailable."


class AIConfigurationError(AIServiceError):
    detail = "AI assistance is not configured."


class AIProviderTimeout(AIServiceError):
    detail = "The AI provider did not respond in time. Please try again later."


class AIProviderFailure(AIServiceError):
    detail = "The AI provider could not complete this request."


class AIInvalidOutput(AIServiceError):
    status_code = 502
    detail = "The AI provider returned an invalid response. Please try again."


class AIRequestTooLarge(AIServiceError):
    status_code = 413
    detail = "The AI request exceeds the supported size."


class AIRateLimitExceeded(AIServiceError):
    status_code = 429
    detail = "The AI request limit has been reached. Please try again later."


class LessonRecommendation(BaseModel):
    model_config = ConfigDict(extra="forbid")

    lessonId: str = Field(min_length=1, max_length=100)
    reason: str = Field(min_length=1, max_length=400)


class LearnerAnalysis(BaseModel):
    model_config = ConfigDict(extra="forbid")

    summary: str = Field(min_length=1, max_length=600)
    strengths: List[str] = Field(max_length=5)
    areasForImprovement: List[str] = Field(max_length=5)
    strugglingTopics: List[str] = Field(max_length=5)
    revisionActivities: List[str] = Field(max_length=5)
    recommendedLessons: List[LessonRecommendation] = Field(max_length=5)
    volunteerActions: List[str] = Field(max_length=5)

    @field_validator(
        "strengths",
        "areasForImprovement",
        "strugglingTopics",
        "revisionActivities",
        "volunteerActions",
    )
    @classmethod
    def validate_list_items(cls, values: List[str]) -> List[str]:
        if any(not item.strip() or len(item) > 400 for item in values):
            raise ValueError("AI response contains an invalid list item")
        return values


class AssessmentFeedback(BaseModel):
    model_config = ConfigDict(extra="forbid")

    encouragement: str = Field(min_length=1, max_length=400)
    explanation: str = Field(min_length=1, max_length=600)
    practiceLessonId: Optional[str] = Field(default=None, max_length=100)
    nextStep: str = Field(min_length=1, max_length=400)


class VolunteerAssistantResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    summary: str = Field(min_length=1, max_length=600)
    supportActions: List[str] = Field(max_length=5)
    lessonIds: List[str] = Field(max_length=5)

    @field_validator("supportActions")
    @classmethod
    def validate_support_actions(cls, values: List[str]) -> List[str]:
        if any(not item.strip() or len(item) > 400 for item in values):
            raise ValueError("AI response contains an invalid action")
        return values


def ai_is_configured() -> bool:
    enabled = os.environ.get("AI_ENABLED", "false").strip().lower() == "true"
    return enabled and bool(os.environ.get("OPENAI_API_KEY", "").strip())


def _request_limit() -> int:
    raw_limit = os.environ.get("AI_REQUESTS_PER_HOUR", "20")
    try:
        limit = int(raw_limit)
    except ValueError as error:
        raise AIConfigurationError() from error
    if limit < 1 or limit > 1000:
        raise AIConfigurationError()
    return limit


def _check_rate_limit(user_id: str) -> None:
    limit = _request_limit()
    now = time.monotonic()
    with _request_lock:
        times = _request_times[user_id]
        while times and now - times[0] >= 3600:
            times.popleft()
        if len(times) >= limit:
            raise AIRateLimitExceeded()
        times.append(now)


def reset_rate_limits_for_tests() -> None:
    with _request_lock:
        _request_times.clear()


async def generate_structured_response(
    *,
    user_id: str,
    system_prompt: str,
    user_payload: dict,
    response_model: Type[T],
) -> T:
    api_key = os.environ.get("OPENAI_API_KEY", "").strip()
    if not ai_is_configured():
        raise AIConfigurationError()
    model = os.environ.get("OPENAI_MODEL", "gpt-4o-mini").strip()
    if not model or len(model) > 100:
        raise AIConfigurationError()

    prompt_content = json.dumps(user_payload, ensure_ascii=False, separators=(",", ":"))
    if len(prompt_content) > MAX_PROMPT_CHARACTERS:
        raise AIRequestTooLarge()
    _check_rate_limit(user_id)

    request_payload = {
        "model": model,
        "temperature": 0.2,
        "max_tokens": 1200,
        "response_format": {"type": "json_object"},
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": prompt_content},
        ],
    }

    try:
        async with httpx.AsyncClient(
            timeout=httpx.Timeout(REQUEST_TIMEOUT_SECONDS, connect=3.0)
        ) as client:
            response = await client.post(
                "https://api.openai.com/v1/chat/completions",
                headers={"Authorization": f"Bearer {api_key}"},
                json=request_payload,
            )
    except httpx.TimeoutException as error:
        raise AIProviderTimeout() from error
    except httpx.HTTPError as error:
        raise AIProviderFailure() from error

    if response.status_code == 429:
        raise AIRateLimitExceeded()
    if response.status_code >= 400:
        raise AIProviderFailure()

    try:
        content = response.json()["choices"][0]["message"]["content"]
        if not isinstance(content, str) or not content:
            raise ValueError("Empty provider response")
        return response_model.model_validate_json(content)
    except (KeyError, IndexError, TypeError, ValueError, ValidationError) as error:
        raise AIInvalidOutput() from error


def validate_recommended_lessons(
    lesson_ids: List[str],
    allowed_lesson_ids: set[str],
) -> None:
    if len(lesson_ids) != len(set(lesson_ids)):
        raise AIInvalidOutput()
    if any(lesson_id not in allowed_lesson_ids for lesson_id in lesson_ids):
        raise AIInvalidOutput()
