import atexit
import asyncio
import json
import os
import tempfile
import uuid
from datetime import date, datetime, timedelta, timezone
from types import SimpleNamespace

_test_db_fd, _test_db_path = tempfile.mkstemp(prefix="adult-literacy-tests-", suffix=".db")
os.close(_test_db_fd)
os.environ["DATABASE_URL"] = f"sqlite:///{_test_db_path.replace(os.sep, '/')}"
os.environ["JWT_SECRET_KEY"] = "isolated-phase2-test-secret-key-32"
os.environ["APP_ENV"] = "test"

import pytest
from fastapi.testclient import TestClient
from main import app
from database import SessionLocal, engine
import models
import auth
import ai_routes
import ai_service
from seed import seed_database
from sync import get_next_cursor
from analytics import _build_analytics, _spreadsheet_safe

client = TestClient(app)
seed_database()


def _remove_test_database():
    engine.dispose()
    if os.path.exists(_test_db_path):
        os.remove(_test_db_path)


atexit.register(_remove_test_database)

def login_headers(username, password):
    response = client.post("/api/auth/login", json={
        "username": username,
        "password": password
    })
    assert response.status_code == 200
    return {"Authorization": f"Bearer {response.json()['access_token']}"}, response.json()["user"]


def test_health():
    res = client.get("/api/health")
    assert res.status_code == 200
    assert res.json()["status"] == "healthy"
    assert res.headers["cache-control"] == "no-store"

def _record_ai_consent(headers, learner_id="learner-1", action="granted"):
    now = datetime.now(timezone.utc).isoformat()
    consent_id = f"ai-consent-{uuid.uuid4()}"
    response = client.post("/api/sync/push", headers=headers, json={
        "deviceId": "ai-consent-test-device",
        "clientTimestamp": now,
        "items": [{
            "id": f"ai-consent-operation-{uuid.uuid4()}",
            "entityType": "aiConsent",
            "entityId": consent_id,
            "operation": "create",
            "payload": {
                "id": consent_id,
                "learnerId": learner_id,
                "purpose": "learner_ai_assistance",
                "action": action,
                "consentVersion": "v1",
                "createdAt": now,
                "updatedAt": now,
                "deviceId": "ai-consent-test-device",
                "deleted": False,
            },
        }],
    })
    assert response.status_code == 200
    assert response.json()["acknowledgements"][0]["success"] is True
    return consent_id


def _analysis_result(**overrides):
    result = {
        "summary": "Use short, regular practice sessions.",
        "strengths": [],
        "areasForImprovement": [],
        "strugglingTopics": [],
        "revisionActivities": ["Review a familiar word together."],
        "recommendedLessons": [],
        "volunteerActions": ["Invite the learner to choose a familiar example."],
    }
    result.update(overrides)
    return result


def test_ai_consent_is_append_only_synced_and_village_scoped():
    headers, volunteer = login_headers("volunteer1@literacy.org", "Password123!")
    consent_id = _record_ai_consent(headers)

    db = SessionLocal()
    try:
        event = db.query(models.AIConsentEvent).filter(
            models.AIConsentEvent.id == consent_id
        ).one()
        assert event.action == "granted"
        assert event.consented_by == volunteer["id"]
    finally:
        db.close()

    changes = client.get("/api/sync/pull?since=0", headers=headers).json()["changes"]
    assert any(event["id"] == consent_id for event in changes["aiConsentEvents"])

    foreign_now = datetime.now(timezone.utc).isoformat()
    foreign_payload = {
        "id": "ai-consent-foreign-test",
        "learnerId": "learner-16",
        "purpose": "learner_ai_assistance",
        "action": "granted",
        "consentVersion": "v1",
        "createdAt": foreign_now,
        "updatedAt": foreign_now,
        "deviceId": "ai-consent-test-device",
        "deleted": False,
    }
    forbidden = client.post("/api/sync/push", headers=headers, json={
        "deviceId": "ai-consent-test-device",
        "clientTimestamp": foreign_now,
        "items": [{
            "id": "ai-consent-foreign-operation",
            "entityType": "aiConsent",
            "entityId": foreign_payload["id"],
            "operation": "create",
            "payload": foreign_payload,
        }],
    })
    assert forbidden.json()["acknowledgements"][0]["success"] is False


def test_ai_requires_synced_consent_and_handles_missing_configuration(monkeypatch):
    headers, _ = login_headers("volunteer1@literacy.org", "Password123!")
    unauthorized = client.post("/api/ai/learners/learner-2/analysis", headers=headers, json={})
    assert unauthorized.status_code == 403

    _record_ai_consent(headers, learner_id="learner-2")
    monkeypatch.setenv("AI_ENABLED", "true")
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    response = client.post("/api/ai/learners/learner-2/analysis", headers=headers, json={})
    assert response.status_code == 503
    assert response.json()["detail"] == ai_service.AIConfigurationError.detail


def test_ai_analysis_uses_minimized_evidence_and_existing_lessons(monkeypatch):
    headers, _ = login_headers("volunteer1@literacy.org", "Password123!")
    _record_ai_consent(headers)
    captured = {}

    async def fake_generate(**kwargs):
        captured.update(kwargs)
        allowed = kwargs["user_payload"]["availableLessonIds"]
        return ai_service.LearnerAnalysis.model_validate(_analysis_result(
            recommendedLessons=[{
                "lessonId": allowed[0],
                "reason": "It is an available lesson for the recorded level.",
            }]
        ))

    monkeypatch.setattr(ai_routes, "generate_structured_response", fake_generate)
    response = client.post("/api/ai/learners/learner-1/analysis", headers=headers, json={})

    assert response.status_code == 200
    assert response.json()["recommendedLessons"][0]["lessonId"] in {
        "level0-letters", "level1-words", "level2-sentences"
    }
    payload = captured["user_payload"]
    assert "currentLevel" in payload
    assert "latestAssessmentScores" in payload
    assert all(key not in payload for key in ("name", "phone", "village", "learnerId", "notes"))
    assert response.json()["evidence"]


def test_ai_analysis_rejects_insufficient_data_and_invalid_lesson(monkeypatch):
    headers, _ = login_headers("volunteer1@literacy.org", "Password123!")
    _record_ai_consent(headers)
    monkeypatch.setattr(ai_routes, "_latest_assessments", lambda *args, **kwargs: [])
    monkeypatch.setattr(ai_routes, "_latest_lesson_attempts", lambda *args, **kwargs: [])
    called = False

    async def should_not_call(**kwargs):
        nonlocal called
        called = True
        return ai_service.LearnerAnalysis.model_validate(_analysis_result())

    monkeypatch.setattr(ai_routes, "generate_structured_response", should_not_call)
    insufficient = client.post("/api/ai/learners/learner-1/analysis", headers=headers, json={})
    assert insufficient.status_code == 422
    assert not called

    monkeypatch.undo()
    headers, _ = login_headers("volunteer1@literacy.org", "Password123!")
    _record_ai_consent(headers)

    async def invalid_lesson(**kwargs):
        return ai_service.LearnerAnalysis.model_validate(_analysis_result(
            recommendedLessons=[{
                "lessonId": "unpublished-lesson",
                "reason": "Try this.",
            }]
        ))

    monkeypatch.setattr(ai_routes, "generate_structured_response", invalid_lesson)
    invalid = client.post("/api/ai/learners/learner-1/analysis", headers=headers, json={})
    assert invalid.status_code == 502


def test_ai_assistant_enforces_village_access_before_provider_call(monkeypatch):
    headers, _ = login_headers("volunteer1@literacy.org", "Password123!")
    called = False

    async def should_not_call(**kwargs):
        nonlocal called
        called = True
        raise AssertionError("Provider must not be called for unauthorized learners")

    monkeypatch.setattr(ai_routes, "generate_structured_response", should_not_call)
    response = client.post("/api/ai/assistant", headers=headers, json={
        "learnerIds": ["learner-1", "learner-16"],
        "topic": "general_progress",
        "language": "en",
    })
    assert response.status_code == 404
    assert not called


def test_ai_revocation_blocks_requests_and_group_assistant_minimizes_data(monkeypatch):
    headers, _ = login_headers("volunteer1@literacy.org", "Password123!")
    _record_ai_consent(headers, learner_id="learner-3", action="granted")
    _record_ai_consent(headers, learner_id="learner-3", action="revoked")

    revoked = client.post(
        "/api/ai/learners/learner-3/analysis",
        headers=headers,
        json={},
    )
    assert revoked.status_code == 403

    _record_ai_consent(headers, learner_id="learner-1", action="granted")
    _record_ai_consent(headers, learner_id="learner-2", action="granted")
    captured = {}

    async def fake_assistant(**kwargs):
        captured.update(kwargs)
        return ai_service.VolunteerAssistantResponse(
            summary="Review the selected practice topic as a group.",
            supportActions=["Use familiar everyday examples."],
            lessonIds=["level0-letters"],
        )

    monkeypatch.setattr(ai_routes, "generate_structured_response", fake_assistant)
    response = client.post("/api/ai/assistant", headers=headers, json={
        "learnerIds": ["learner-1", "learner-2"],
        "topic": "letter_recognition",
        "language": "kn",
    })
    assert response.status_code == 200
    assert response.json()["language"] == "kn"
    data = captured["user_payload"]
    assert len(data["learners"]) == 2
    assert all("learnerId" not in learner and "name" not in learner for learner in data["learners"])


def test_ai_feedback_does_not_change_official_assessment(monkeypatch):
    headers, _ = login_headers("volunteer1@literacy.org", "Password123!")
    _record_ai_consent(headers)
    db = SessionLocal()
    try:
        assessment = db.query(models.Assessment).filter(
            models.Assessment.learner_id == "learner-1",
            models.Assessment.deleted.is_(False),
        ).first()
        assessment_id = assessment.id
        before = (
            assessment.total_score,
            assessment.computed_level,
            assessment.letter_score,
            assessment.word_score,
            assessment.sentence_score,
            assessment.writing_score,
            assessment.numeracy_score,
        )
    finally:
        db.close()

    feedback_input = {}

    async def fake_feedback(**kwargs):
        feedback_input.update(kwargs["user_payload"])
        return ai_service.AssessmentFeedback(
            encouragement="Keep practicing.",
            explanation="Try reading familiar words slowly.",
            practiceLessonId=kwargs["user_payload"]["practiceLessonId"],
            nextStep="Practice together for a few minutes.",
        )

    monkeypatch.setattr(ai_routes, "generate_structured_response", fake_feedback)
    response = client.post(
        f"/api/ai/learners/learner-1/assessments/{assessment_id}/feedback",
        headers=headers,
        json={},
    )
    assert response.status_code == 200
    assert response.json()["practiceLessonId"] == feedback_input["practiceLessonId"]

    db = SessionLocal()
    try:
        unchanged = db.query(models.Assessment).filter(
            models.Assessment.id == assessment_id
        ).one()
        assert (
            unchanged.total_score,
            unchanged.computed_level,
            unchanged.letter_score,
            unchanged.word_score,
            unchanged.sentence_score,
            unchanged.writing_score,
            unchanged.numeracy_score,
        ) == before
    finally:
        db.close()


def test_ai_service_handles_timeout_provider_failure_and_invalid_output(monkeypatch):
    monkeypatch.setenv("AI_ENABLED", "true")
    monkeypatch.setenv("OPENAI_API_KEY", "test-only-key")
    ai_service.reset_rate_limits_for_tests()

    class FakeResponse:
        def __init__(self, status_code, body):
            self.status_code = status_code
            self.body = body

        def json(self):
            return self.body

    class FakeClient:
        def __init__(self, *args, **kwargs):
            self.response = None

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return None

        async def post(self, *args, **kwargs):
            return self.response

    client_stub = FakeClient()
    monkeypatch.setattr(ai_service.httpx, "AsyncClient", lambda *args, **kwargs: client_stub)
    params = {
        "user_id": "test-provider-user",
        "system_prompt": "Return JSON.",
        "user_payload": {"level": 1},
        "response_model": ai_service.AssessmentFeedback,
    }

    async def timeout(*args, **kwargs):
        raise ai_service.httpx.ReadTimeout("test timeout")

    client_stub.post = timeout
    with pytest.raises(ai_service.AIProviderTimeout):
        asyncio.run(ai_service.generate_structured_response(**params))

    client_stub.post = lambda *args, **kwargs: asyncio.sleep(
        0, result=FakeResponse(500, {})
    )
    with pytest.raises(ai_service.AIProviderFailure):
        asyncio.run(ai_service.generate_structured_response(**params))

    client_stub.post = lambda *args, **kwargs: asyncio.sleep(
        0,
        result=FakeResponse(200, {
            "choices": [{"message": {"content": json.dumps({"encouragement": 4})}}]
        }),
    )
    with pytest.raises(ai_service.AIInvalidOutput):
        asyncio.run(ai_service.generate_structured_response(**params))


def test_ai_service_request_limit_is_enforced(monkeypatch):
    monkeypatch.setenv("AI_ENABLED", "true")
    monkeypatch.setenv("OPENAI_API_KEY", "test-only-key")
    monkeypatch.setenv("AI_REQUESTS_PER_HOUR", "1")
    ai_service.reset_rate_limits_for_tests()

    class FakeResponse:
        status_code = 200

        def json(self):
            return {"choices": [{"message": {"content": json.dumps({
                "encouragement": "Keep going.",
                "explanation": "Practice a little each day.",
                "practiceLessonId": None,
                "nextStep": "Read one familiar word.",
            })}}]}

    class FakeClient:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return None

        async def post(self, *args, **kwargs):
            return FakeResponse()

    monkeypatch.setattr(ai_service.httpx, "AsyncClient", lambda *args, **kwargs: FakeClient())
    params = {
        "user_id": "rate-limited-user",
        "system_prompt": "Return JSON.",
        "user_payload": {"level": 1},
        "response_model": ai_service.AssessmentFeedback,
    }
    assert asyncio.run(ai_service.generate_structured_response(**params)).encouragement
    with pytest.raises(ai_service.AIRateLimitExceeded):
        asyncio.run(ai_service.generate_structured_response(**params))


def test_sync_cursor_increment_rolls_back_with_operation():
    db = SessionLocal()
    try:
        tracker = db.query(models.SyncCursorTracker).first()
        original_cursor = tracker.current_cursor
        assert get_next_cursor(db) == original_cursor + 1
        db.rollback()
        assert db.query(models.SyncCursorTracker).first().current_cursor == original_cursor
    finally:
        db.close()


def test_seed_refuses_to_delete_existing_records():
    db = SessionLocal()
    try:
        original_users = db.query(models.User).count()
        original_learners = db.query(models.Learner).count()
    finally:
        db.close()

    with pytest.raises(RuntimeError, match="Refusing to replace existing database records"):
        seed_database()

    db = SessionLocal()
    try:
        assert db.query(models.User).count() == original_users
        assert db.query(models.Learner).count() == original_learners
    finally:
        db.close()


def test_seed_is_disabled_in_production(monkeypatch):
    monkeypatch.setenv("APP_ENV", "production")
    with pytest.raises(RuntimeError, match="Demo seeding is disabled"):
        seed_database(replace_existing=True)


@pytest.mark.parametrize("value", ["=1+1", "  +cmd", "-3", "@SUM(A1:A2)"])
def test_csv_exports_neutralize_spreadsheet_formulas(value):
    assert _spreadsheet_safe(value) == "'" + value


def test_analytics_uses_latest_attendance_mark_and_actual_activity():
    learner = SimpleNamespace(
        id="learner-a",
        deleted=False,
        village="Village A",
        batch_id="batch-a",
        current_level=1,
        created_at="2026-10-01T00:00:00Z",
    )
    batch = SimpleNamespace(
        id="batch-a", name="Morning Class", village="Village A", deleted=False
    )
    older_mark = SimpleNamespace(
        id="event-a", learner_id="learner-a", batch_id="batch-a",
        date="2026-11-01", status="present", marked_by="Old Mark",
        timestamp="2026-11-01T10:00:00Z", deleted=False,
    )
    latest_mark = SimpleNamespace(
        id="event-b", learner_id="learner-a", batch_id="batch-a",
        date="2026-11-01", status="absent", marked_by="Actual Volunteer",
        timestamp="2026-11-01T10:05:00Z", deleted=False,
    )
    assessment = SimpleNamespace(
        id="assessment-a", learner_id="learner-a", batch_id="batch-a",
        assessed_by="Actual Volunteer", deleted=False,
    )

    data = _build_analytics(
        [learner],
        [batch],
        [older_mark, latest_mark],
        [assessment],
        reference_date=date(2026, 11, 1),
    )

    assert data["overallAttendanceRate"] == 0
    assert data["attendanceRecords"] == 1
    assert data["atRiskCount"] == 1
    assert data["villageAttendance"] == [{
        "village": "Village A",
        "rate": 0,
        "learners": 1,
        "attendanceRecords": 1,
    }]
    assert data["batchAttendance"][0]["rate"] == 0
    assert data["volunteerActivity"] == [{
        "volunteer": "Actual Volunteer",
        "sessions": 1,
        "assessments": 1,
    }]


def test_analytics_reports_no_data_instead_of_fabricated_rates():
    batch = SimpleNamespace(
        id="batch-a", name="Morning Class", village="Village A", deleted=False
    )
    data = _build_analytics([], [batch], [], [], reference_date=date(2026, 11, 1))

    assert data["totalLearners"] == 0
    assert data["overallAttendanceRate"] is None
    assert data["atRiskCount"] == 0
    assert data["villageAttendance"] == []
    assert data["batchAttendance"][0]["rate"] is None
    assert data["volunteerActivity"] == []


def test_analytics_does_not_count_sessions_before_learner_enrollment():
    learner = SimpleNamespace(
        id="learner-a",
        deleted=False,
        village="Village A",
        batch_id="batch-a",
        current_level=0,
        created_at="2026-11-01T00:00:00Z",
    )
    batch = SimpleNamespace(
        id="batch-a", name="Morning Class", village="Village A", deleted=False
    )
    events = [
        SimpleNamespace(
            id=f"event-{day}",
            learner_id="learner-a",
            batch_id="batch-a",
            date=f"2026-10-{day:02d}",
            status="absent",
            marked_by="Volunteer",
            timestamp=f"2026-10-{day:02d}T10:00:00Z",
            deleted=False,
        )
        for day in (28, 29, 30)
    ]

    data = _build_analytics(
        [learner], [batch], events, [], reference_date=date(2026, 11, 1)
    )

    assert data["atRiskCount"] == 0


def test_login_valid_and_invalid():
    # Valid login
    res = client.post("/api/auth/login", json={
        "username": "volunteer1@literacy.org",
        "password": "Password123!"
    })
    assert res.status_code == 200
    data = res.json()
    assert "access_token" in data
    assert data["user"]["email"] == "volunteer1@literacy.org"
    assert data["user"]["role"] == "volunteer"

    # Invalid password
    res_bad = client.post("/api/auth/login", json={
        "username": "volunteer1@literacy.org",
        "password": "WrongPassword!"
    })
    assert res_bad.status_code == 401
    assert client.post("/api/auth/login", json={
        "username": "x" * 255,
        "password": "password"
    }).status_code == 422

def test_sync_push_and_pull():
    # 1. Login to get token
    headers, _ = login_headers("volunteer1@literacy.org", "Password123!")

    # 2. Push a new learner created offline
    learner_id = "test-learner-push-1"
    now_iso = "2026-10-18T10:00:00Z"

    push_payload = {
        "deviceId": "dev-test-1",
        "clientTimestamp": now_iso,
        "items": [
            {
                "id": "outbox-op-1",
                "entityType": "learner",
                "entityId": learner_id,
                "operation": "create",
                "payload": {
                    "id": learner_id,
                    "name": "Devi Gowda",
                    "age": 35,
                    "gender": "female",
                    "village": "Shivapura",
                    "phone": "9898989898",
                    "language": "kn",
                    "baselineLevel": 0,
                    "currentLevel": 1,
                    "batchId": "batch-shivapura-1",
                    "createdAt": now_iso,
                    "updatedAt": now_iso,
                    "deviceId": "dev-test-1",
                    "deleted": False,
                    "fieldTimestamps": {
                        "name": now_iso,
                        "age": now_iso,
                        "currentLevel": now_iso
                    }
                }
            },
            {
                "id": "outbox-op-2",
                "entityType": "attendanceEvent",
                "entityId": "att-test-event-1",
                "operation": "create",
                "payload": {
                    "id": "att-test-event-1",
                    "learnerId": learner_id,
                    "batchId": "batch-shivapura-1",
                    "date": "2026-10-18",
                    "status": "present",
                    "markedBy": "Meera Patel",
                    "timestamp": now_iso,
                    "createdAt": now_iso,
                    "updatedAt": now_iso,
                    "deviceId": "dev-test-1",
                    "deleted": False
                }
            }
        ]
    }

    push_res = client.post("/api/sync/push", json=push_payload, headers=headers)
    assert push_res.status_code == 200
    push_data = push_res.json()
    assert "outbox-op-1" in push_data["processedItemIds"]
    assert "outbox-op-2" in push_data["processedItemIds"]
    assert push_data["serverCursor"] > 0

    # 3. Pull changes and verify the pushed learner is returned
    pull_res = client.get("/api/sync/pull?since=0", headers=headers)
    assert pull_res.status_code == 200
    pull_data = pull_res.json()
    pushed_learners = [l for l in pull_data["changes"]["learners"] if l["id"] == learner_id]
    assert len(pushed_learners) == 1
    assert pushed_learners[0]["name"] == "Devi Gowda"


def test_sync_push_acknowledges_invalid_operations_without_processing_them():
    headers, _ = login_headers("volunteer1@literacy.org", "Password123!")
    response = client.post(
        "/api/sync/push",
        headers=headers,
        json={
            "deviceId": "test-device",
            "clientTimestamp": "2026-10-18T10:00:00Z",
            "items": [
                {
                    "id": "invalid-entity-operation",
                    "entityType": "unsupported",
                    "entityId": "unsupported-1",
                    "operation": "create",
                    "payload": {}
                },
                {
                    "id": "invalid-payload-operation",
                    "entityType": "learner",
                    "entityId": "invalid-learner",
                    "operation": "create",
                    "payload": {"id": "invalid-learner", "name": ""}
                },
                {
                    "id": "unsupported-operation",
                    "entityType": "learner",
                    "entityId": "unsupported-operation-learner",
                    "operation": "replace",
                    "payload": {}
                }
            ]
        }
    )

    assert response.status_code == 200
    result = response.json()
    assert result["processedItemIds"] == []
    assert [ack["itemId"] for ack in result["acknowledgements"]] == [
        "invalid-entity-operation",
        "invalid-payload-operation",
        "unsupported-operation"
    ]
    assert all(not ack["success"] and not ack["retryable"] for ack in result["acknowledgements"])


def test_sync_operation_ids_are_idempotent_and_cannot_be_reused():
    headers, _ = login_headers("volunteer1@literacy.org", "Password123!")
    learner_id = "phase2-idempotent-learner"
    operation_id = "phase2-idempotent-operation"
    timestamp = "2026-10-18T10:00:00Z"
    payload = {
        "id": learner_id,
        "name": "Lakshmi Rao",
        "age": 34,
        "gender": "female",
        "village": "Shivapura",
        "language": "kn",
        "baselineLevel": 0,
        "currentLevel": 0,
        "batchId": "batch-shivapura-1",
        "createdAt": timestamp,
        "updatedAt": timestamp,
        "deviceId": "test-device",
        "deleted": False,
        "fieldTimestamps": {"name": timestamp, "baselineLevel": timestamp}
    }
    request = {
        "deviceId": "test-device",
        "clientTimestamp": timestamp,
        "items": [{
            "id": operation_id,
            "entityType": "learner",
            "entityId": learner_id,
            "operation": "create",
            "payload": payload
        }]
    }

    first = client.post("/api/sync/push", json=request, headers=headers)
    duplicate = client.post("/api/sync/push", json=request, headers=headers)
    assert first.json()["acknowledgements"][0]["success"] is True
    assert duplicate.json()["acknowledgements"][0]["success"] is True
    assert duplicate.json()["processedItemIds"] == [operation_id]

    conflicting_request = {
        **request,
        "items": [{
            **request["items"][0],
            "payload": {**payload, "name": "Different Name"}
        }]
    }
    conflict = client.post("/api/sync/push", json=conflicting_request, headers=headers)
    acknowledgement = conflict.json()["acknowledgements"][0]
    assert acknowledgement["success"] is False
    assert acknowledgement["retryable"] is False

    db = SessionLocal()
    try:
        stored = db.query(models.Learner).filter(
            models.Learner.id == learner_id
        ).one()
        assert stored.name == "Lakshmi Rao"
    finally:
        db.close()


def test_server_merge_preserves_newer_baseline_level_and_other_device_edits():
    headers, _ = login_headers("volunteer1@literacy.org", "Password123!")
    learner_id = "phase2-baseline-merge-learner"
    base_time = "2026-10-18T10:00:00Z"
    newer_time = "2026-10-18T10:20:00Z"
    payload = {
        "id": learner_id,
        "name": "Original Name",
        "age": 34,
        "gender": "female",
        "village": "Shivapura",
        "phone": "9900112233",
        "language": "kn",
        "baselineLevel": 0,
        "currentLevel": 0,
        "batchId": "batch-shivapura-1",
        "createdAt": base_time,
        "updatedAt": base_time,
        "deviceId": "device-one",
        "deleted": False,
        "fieldTimestamps": {"name": base_time, "baselineLevel": base_time}
    }
    client.post("/api/sync/push", headers=headers, json={
        "deviceId": "device-one",
        "clientTimestamp": base_time,
        "items": [{
            "id": "phase2-baseline-create",
            "entityType": "learner",
            "entityId": learner_id,
            "operation": "create",
            "payload": payload
        }]
    })

    second_payload = {
        **payload,
        "name": "Stale Other-Device Name",
        "baselineLevel": 2,
        "updatedAt": newer_time,
        "deviceId": "device-two",
        "fieldTimestamps": {
            "name": base_time,
            "baselineLevel": newer_time
        }
    }
    second_payload.pop("phone")
    response = client.post("/api/sync/push", headers=headers, json={
        "deviceId": "device-two",
        "clientTimestamp": newer_time,
        "items": [{
            "id": "phase2-baseline-update",
            "entityType": "learner",
            "entityId": learner_id,
            "operation": "update",
            "payload": second_payload
        }]
    })
    assert response.json()["acknowledgements"][0]["success"] is True

    deleted_at = "2026-10-18T10:30:00Z"
    deletion_payload = {
        **second_payload,
        "deleted": True,
        "updatedAt": deleted_at
    }
    client.post("/api/sync/push", headers=headers, json={
        "deviceId": "device-two",
        "clientTimestamp": deleted_at,
        "items": [{
            "id": "phase2-baseline-delete",
            "entityType": "learner",
            "entityId": learner_id,
            "operation": "delete",
            "payload": deletion_payload
        }]
    })
    restore_payload = {
        **second_payload,
        "deleted": False,
        "updatedAt": "2026-10-18T10:40:00Z"
    }
    client.post("/api/sync/push", headers=headers, json={
        "deviceId": "device-one",
        "clientTimestamp": "2026-10-18T10:40:00Z",
        "items": [{
            "id": "phase2-baseline-stale-update",
            "entityType": "learner",
            "entityId": learner_id,
            "operation": "update",
            "payload": restore_payload
        }]
    })

    db = SessionLocal()
    try:
        stored = db.query(models.Learner).filter(models.Learner.id == learner_id).one()
        assert stored.baseline_level == 2
        assert stored.name == "Original Name"
        assert stored.phone == "9900112233"
        assert stored.deleted is True
    finally:
        db.close()


def test_attendance_and_assessments_remain_append_only():
    headers, _ = login_headers("volunteer1@literacy.org", "Password123!")
    db = SessionLocal()
    try:
        learner = db.query(models.Learner).filter(
            models.Learner.village == "Shivapura"
        ).first()
        learner_id = learner.id
        batch_id = learner.batch_id
    finally:
        db.close()

    timestamp = "2026-10-18T10:00:00Z"
    records = [
        {
            "entityType": "attendanceEvent",
            "entityId": "phase2-append-attendance",
            "payload": {
                "id": "phase2-append-attendance",
                "learnerId": learner_id,
                "batchId": batch_id,
                "date": "2026-10-18",
                "status": "present",
                "markedBy": "Volunteer",
                "timestamp": timestamp,
                "createdAt": timestamp,
                "updatedAt": timestamp,
                "deviceId": "device-one",
                "deleted": False
            }
        },
        {
            "entityType": "assessment",
            "entityId": "phase2-append-assessment",
            "payload": {
                "id": "phase2-append-assessment",
                "learnerId": learner_id,
                "batchId": batch_id,
                "assessedBy": "Volunteer",
                "date": "2026-10-18",
                "letterScore": 4,
                "wordScore": 4,
                "sentenceScore": 4,
                "writingScore": 4,
                "numeracyScore": 4,
                "totalScore": 20,
                "computedLevel": 1,
                "createdAt": timestamp,
                "updatedAt": timestamp,
                "deviceId": "device-one",
                "deleted": False
            }
        }
    ]

    for index, record in enumerate(records):
        create = {
            "id": f"phase2-append-create-{index}",
            "operation": "create",
            **record
        }
        first = client.post("/api/sync/push", headers=headers, json={
            "deviceId": "device-one",
            "clientTimestamp": timestamp,
            "items": [create]
        })
        assert first.json()["acknowledgements"][0]["success"] is True

        changed_payload = {
            **record["payload"],
            "status": "absent",
            "letterScore": 9,
            "totalScore": 25
        }
        conflict = client.post("/api/sync/push", headers=headers, json={
            "deviceId": "device-two",
            "clientTimestamp": "2026-10-18T10:10:00Z",
            "items": [{
                "id": f"phase2-append-conflict-{index}",
                "entityType": record["entityType"],
                "entityId": record["entityId"],
                "operation": "create",
                "payload": changed_payload
            }]
        })
        acknowledgement = conflict.json()["acknowledgements"][0]
        assert acknowledgement["success"] is False
        assert acknowledgement["retryable"] is False

    db = SessionLocal()
    try:
        event = db.query(models.AttendanceEvent).filter(
            models.AttendanceEvent.id == "phase2-append-attendance"
        ).one()
        assessment = db.query(models.Assessment).filter(
            models.Assessment.id == "phase2-append-assessment"
        ).one()
        assert event.status == "present"
        assert assessment.letter_score == 4
    finally:
        db.close()

def test_lesson_attempts_are_server_graded_persisted_and_village_scoped():
    headers, _ = login_headers("volunteer1@literacy.org", "Password123!")
    timestamp = "2026-10-18T10:00:00Z"
    payload = {
        "id": "phase4-lesson-attempt",
        "learnerId": "learner-1",
        "batchId": "batch-shivapura-1",
        "lessonId": "level0-letters",
        "submittedBy": "Client-supplied name",
        "attemptedAt": timestamp,
        "answers": {"q1": 0, "q2": 2, "q3": 1},
        "score": 0,
        "totalQuestions": 3,
        "passed": False,
        "createdAt": timestamp,
        "updatedAt": timestamp,
        "deviceId": "device-one",
        "deleted": False,
    }

    created = client.post("/api/sync/push", headers=headers, json={
        "deviceId": "device-one",
        "clientTimestamp": timestamp,
        "items": [{
            "id": "phase4-lesson-operation",
            "entityType": "lessonAttempt",
            "entityId": payload["id"],
            "operation": "create",
            "payload": payload,
        }]
    })
    acknowledgement = created.json()["acknowledgements"][0]
    assert acknowledgement["success"] is True

    db = SessionLocal()
    try:
        stored = db.query(models.LessonAttempt).filter(
            models.LessonAttempt.id == payload["id"]
        ).one()
        assert stored.score == 3
        assert stored.total_questions == 3
        assert stored.passed is True
        assert stored.submitted_by == "Meera Patel"
        learner = db.query(models.Learner).filter(
            models.Learner.id == "learner-1"
        ).one()
        assert learner.current_level == 2
    finally:
        db.close()

    db = SessionLocal()
    try:
        tracker = db.query(models.SyncCursorTracker).first()
        tracker.current_cursor += 1
        db.add(models.LessonAttempt(
            id="phase4-foreign-village-attempt",
            learner_id="learner-16",
            batch_id="batch-hulikal-2",
            lesson_id="level0-letters",
            submitted_by="Other Volunteer",
            attempted_at=timestamp,
            answers_json='{"q1":0,"q2":2,"q3":1}',
            score=3,
            total_questions=3,
            passed=True,
            created_at=timestamp,
            updated_at=timestamp,
            device_id="other-device",
            deleted=False,
            server_cursor=tracker.current_cursor,
        ))
        db.commit()
    finally:
        db.close()

    pulled = client.get("/api/sync/pull?since=0", headers=headers).json()
    assert pulled["changes"]["lessonAttempts"] == [{
        "id": payload["id"],
        "learnerId": "learner-1",
        "batchId": "batch-shivapura-1",
        "lessonId": "level0-letters",
        "submittedBy": "Meera Patel",
        "attemptedAt": timestamp,
        "answers": {"q1": 0, "q2": 2, "q3": 1},
        "score": 3,
        "totalQuestions": 3,
        "passed": True,
        "createdAt": timestamp,
        "updatedAt": timestamp,
        "deviceId": "device-one",
        "deleted": False,
    }]

    out_of_scope_payload = {
        **payload,
        "id": "phase4-out-of-scope-attempt",
        "learnerId": "learner-16",
        "batchId": "batch-hulikal-2",
    }
    out_of_scope = client.post("/api/sync/push", headers=headers, json={
        "deviceId": "device-one",
        "clientTimestamp": timestamp,
        "items": [{
            "id": "phase4-out-of-scope-operation",
            "entityType": "lessonAttempt",
            "entityId": out_of_scope_payload["id"],
            "operation": "create",
            "payload": out_of_scope_payload,
        }]
    }).json()["acknowledgements"][0]
    assert out_of_scope["success"] is False
    assert out_of_scope["retryable"] is False


def test_lesson_attempts_reject_unknown_lessons_and_incomplete_answers():
    headers, _ = login_headers("volunteer1@literacy.org", "Password123!")
    timestamp = "2026-10-18T10:00:00Z"
    payload = {
        "id": "phase4-invalid-lesson-attempt",
        "learnerId": "learner-1",
        "batchId": "batch-shivapura-1",
        "lessonId": "unpublished-lesson",
        "submittedBy": "Meera Patel",
        "attemptedAt": timestamp,
        "answers": {"q1": 0, "q2": 2},
        "createdAt": timestamp,
        "updatedAt": timestamp,
        "deviceId": "device-one",
        "deleted": False,
    }

    response = client.post("/api/sync/push", headers=headers, json={
        "deviceId": "device-one",
        "clientTimestamp": timestamp,
        "items": [{
            "id": "phase4-invalid-lesson-operation",
            "entityType": "lessonAttempt",
            "entityId": payload["id"],
            "operation": "create",
            "payload": payload,
        }]
    }).json()["acknowledgements"][0]
    assert response["success"] is False
    assert response["retryable"] is False

    incomplete_payload = {
        **payload,
        "id": "phase4-incomplete-lesson-attempt",
        "lessonId": "level0-letters",
    }
    incomplete = client.post("/api/sync/push", headers=headers, json={
        "deviceId": "device-one",
        "clientTimestamp": timestamp,
        "items": [{
            "id": "phase4-incomplete-lesson-operation",
            "entityType": "lessonAttempt",
            "entityId": incomplete_payload["id"],
            "operation": "create",
            "payload": incomplete_payload,
        }]
    }).json()["acknowledgements"][0]
    assert incomplete["success"] is False
    assert incomplete["retryable"] is False


def test_admin_analytics_and_exports():
    # Login as admin
    headers, _ = login_headers("admin@literacy.org", "AdminPass123!")

    # Analytics
    res_analytics = client.get("/api/admin/analytics", headers=headers)
    assert res_analytics.status_code == 200
    data = res_analytics.json()
    assert data["totalLearners"] >= 40
    assert data["overallAttendanceRate"] > 0
    assert data["attendanceRecords"] > 0
    assert data["assessmentCount"] > 0
    assert len(data["levelFunnel"]) == 5
    assert data["batchAttendance"]
    assert data["volunteerActivity"]
    assert data["attendanceMethod"] == "Latest non-deleted mark per learner, batch, and date"

    # CSV exports
    res_csv = client.get("/api/admin/export/learners.csv", headers=headers)
    assert res_csv.status_code == 200
    assert "text/csv" in res_csv.headers["content-type"]
    assert "Full Name" in res_csv.text

    res_attendance_csv = client.get(
        "/api/admin/export/attendance.csv",
        headers=headers
    )
    assert res_attendance_csv.status_code == 200
    assert "text/csv" in res_attendance_csv.headers["content-type"]

    assert client.get("/api/insights/cohort-risk", headers=headers).status_code == 404
    assert client.post("/api/assessments/ai", headers=headers, json={}).status_code == 404


@pytest.mark.parametrize(
    ("method", "path", "payload"),
    [
        ("get", "/api/sync/pull?since=0", None),
        ("post", "/api/sync/push", {"deviceId": "test", "clientTimestamp": "now", "items": []}),
        ("get", "/api/admin/analytics", None),
        ("get", "/api/admin/export/learners.csv", None),
        ("get", "/api/admin/export/attendance.csv", None),
    ]
)
def test_protected_endpoints_reject_missing_authentication(method, path, payload):
    response = getattr(client, method)(path, json=payload) if payload else getattr(client, method)(path)
    assert response.status_code == 401


@pytest.mark.parametrize(
    ("method", "path", "payload"),
    [
        ("get", "/api/sync/pull?since=0", None),
        ("post", "/api/sync/push", {"deviceId": "test", "clientTimestamp": "now", "items": []}),
        ("get", "/api/admin/analytics", None),
    ]
)
def test_protected_endpoints_reject_invalid_jwt(method, path, payload):
    headers = {"Authorization": "Bearer not-a-valid-jwt"}
    response = (
        getattr(client, method)(path, json=payload, headers=headers)
        if payload else getattr(client, method)(path, headers=headers)
    )
    assert response.status_code == 401


def test_protected_endpoints_reject_expired_jwt():
    _, user = login_headers("volunteer1@literacy.org", "Password123!")
    expired_token = auth.create_access_token(
        {"sub": user["id"]},
        expires_delta=timedelta(seconds=-1)
    )
    headers = {"Authorization": f"Bearer {expired_token}"}

    assert client.get("/api/sync/pull?since=0", headers=headers).status_code == 401
    assert client.get("/api/admin/analytics", headers=headers).status_code == 401


def test_volunteer_is_forbidden_from_admin_apis():
    headers, _ = login_headers("volunteer1@literacy.org", "Password123!")
    requests = [
        ("get", "/api/admin/analytics", None),
        ("get", "/api/admin/export/learners.csv", None),
        ("get", "/api/admin/export/attendance.csv", None),
    ]

    for method, path, payload in requests:
        response = (
            getattr(client, method)(path, json=payload, headers=headers)
            if payload else getattr(client, method)(path, headers=headers)
        )
        assert response.status_code == 403


def test_volunteer_sync_is_limited_to_assigned_village():
    headers, _ = login_headers("volunteer1@literacy.org", "Password123!")
    pull_response = client.get("/api/sync/pull?since=0", headers=headers)
    assert pull_response.status_code == 200
    changes = pull_response.json()["changes"]
    assert all(learner["village"] == "Shivapura" for learner in changes["learners"])
    assert all(batch["village"] == "Shivapura" for batch in changes["batches"])
    db = SessionLocal()
    try:
        village_learner_ids = {
            learner.id for learner in db.query(models.Learner).filter(
                models.Learner.village == "Shivapura"
            ).all()
        }
        village_batch_ids = {
            batch.id for batch in db.query(models.Batch).filter(
                models.Batch.village == "Shivapura"
            ).all()
        }
    finally:
        db.close()
    assert all(event["learnerId"] in village_learner_ids for event in changes["attendanceEvents"])
    assert all(event["batchId"] in village_batch_ids for event in changes["attendanceEvents"])

    push_response = client.post(
        "/api/sync/push",
        headers=headers,
        json={
            "deviceId": "test-device",
            "clientTimestamp": "2026-10-18T10:00:00Z",
            "items": [{
                "id": "out-of-scope-operation",
                "entityType": "learner",
                "entityId": "out-of-scope-learner",
                "operation": "create",
                "payload": {
                    "id": "out-of-scope-learner",
                    "name": "Out of Scope",
                    "age": 30,
                    "gender": "female",
                    "village": "Hulikal",
                    "language": "kn",
                    "baselineLevel": 0,
                    "currentLevel": 0,
                    "batchId": "batch-hulikal-2",
                    "createdAt": "2026-10-18T10:00:00Z",
                    "updatedAt": "2026-10-18T10:00:00Z",
                    "deviceId": "test-device",
                    "deleted": False,
                    "fieldTimestamps": {}
                }
            }]
        }
    )
    assert push_response.status_code == 200
    acknowledgement = push_response.json()["acknowledgements"][0]
    assert acknowledgement["success"] is False
    assert acknowledgement["retryable"] is False
    assert push_response.json()["processedItemIds"] == []
