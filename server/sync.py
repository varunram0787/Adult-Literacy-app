import json
import hashlib
import logging
import re
from datetime import datetime, timezone
from typing import List, Dict, Any, Literal, Optional
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, ConfigDict, Field, StrictInt, ValidationError, field_validator, model_validator
from sqlalchemy import select, update
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session
from database import get_db
import models
import auth
from curriculum import grade_lesson_attempt

router = APIRouter(prefix="/api/sync", tags=["sync"])
logger = logging.getLogger(__name__)

class PushItem(BaseModel):
    id: str
    entityType: str
    entityId: str
    operation: str
    payload: Dict[str, Any]
    clientTimestamp: Optional[str] = None
    retryCount: Optional[int] = 0

class SyncPayload(BaseModel):
    model_config = ConfigDict(extra="ignore")

    id: str = Field(min_length=1)
    createdAt: str = Field(min_length=1)
    updatedAt: str = Field(min_length=1)
    deviceId: Optional[str] = None
    deleted: bool = False

    @field_validator("createdAt", "updatedAt")
    @classmethod
    def validate_timestamps(cls, value: str) -> str:
        try:
            datetime.fromisoformat(value.replace("Z", "+00:00"))
        except ValueError as error:
            raise ValueError("Timestamp must be ISO 8601") from error
        return value

class LearnerPayload(SyncPayload):
    name: str = Field(min_length=2, max_length=200)
    age: int = Field(ge=12, le=105)
    gender: Literal["female", "male", "other"]
    village: str = Field(min_length=1, max_length=200)
    phone: Optional[str] = None
    language: Literal["en", "kn", "hi"]
    baselineLevel: int = Field(ge=0, le=4)
    currentLevel: int = Field(ge=0, le=4)
    batchId: str = Field(min_length=1)
    fieldTimestamps: Dict[str, str] = Field(default_factory=dict)

class BatchPayload(SyncPayload):
    name: str = Field(min_length=1, max_length=200)
    village: str = Field(min_length=1, max_length=200)
    volunteerId: str = Field(min_length=1)
    scheduleDescription: str = Field(max_length=500)
    scheduleDays: Optional[List[StrictInt]] = None
    startTime: Optional[str] = None
    endTime: Optional[str] = None
    fieldTimestamps: Dict[str, str] = Field(default_factory=dict)

    @field_validator("scheduleDays")
    @classmethod
    def validate_schedule_days(cls, value):
        if value is not None and (len(set(value)) != len(value) or any(day < 1 or day > 7 for day in value)):
            raise ValueError("Schedule days must be unique ISO weekdays from 1 to 7")
        return value

    @field_validator("startTime", "endTime")
    @classmethod
    def validate_schedule_time(cls, value):
        if value is not None and not re.fullmatch(r"(?:[01]\d|2[0-3]):[0-5]\d", value):
            raise ValueError("Schedule time must use 24-hour HH:MM format")
        return value

    @model_validator(mode="after")
    def validate_schedule_range(self):
        has_schedule = bool(self.scheduleDays or self.startTime or self.endTime)
        if has_schedule and not (self.scheduleDays and self.startTime and self.endTime):
            raise ValueError("Recurring schedules need class days, start time, and end time")
        if self.startTime and self.endTime and self.endTime <= self.startTime:
            raise ValueError("Class end time must be later than its start time")
        return self

class AttendancePayload(SyncPayload):
    learnerId: str = Field(min_length=1)
    batchId: str = Field(min_length=1)
    date: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    status: Literal["present", "absent"]
    markedBy: str = Field(min_length=1, max_length=200)
    timestamp: str = Field(min_length=1)

    @field_validator("date")
    @classmethod
    def validate_date(cls, value: str) -> str:
        datetime.strptime(value, "%Y-%m-%d")
        return value

class AssessmentPayload(SyncPayload):
    learnerId: str = Field(min_length=1)
    batchId: str = Field(min_length=1)
    assessedBy: str = Field(min_length=1, max_length=200)
    date: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    letterScore: int = Field(ge=0, le=10)
    wordScore: int = Field(ge=0, le=10)
    sentenceScore: int = Field(ge=0, le=10)
    writingScore: int = Field(ge=0, le=10)
    numeracyScore: int = Field(ge=0, le=10)
    totalScore: int = Field(ge=0, le=50)
    computedLevel: int = Field(ge=0, le=4)
    milestoneUnlocked: Optional[str] = None
    notes: Optional[str] = None

    @field_validator("date")
    @classmethod
    def validate_date(cls, value: str) -> str:
        datetime.strptime(value, "%Y-%m-%d")
        return value

    @model_validator(mode="after")
    def validate_total_score(self) -> "AssessmentPayload":
        skill_total = (
            self.letterScore
            + self.wordScore
            + self.sentenceScore
            + self.writingScore
            + self.numeracyScore
        )
        if self.totalScore != skill_total:
            raise ValueError("Total score must match the sum of skill scores")
        return self

class LessonAttemptPayload(SyncPayload):
    learnerId: str = Field(min_length=1)
    batchId: str = Field(min_length=1)
    lessonId: str = Field(min_length=1, max_length=100)
    submittedBy: str = Field(min_length=1, max_length=200)
    attemptedAt: str = Field(min_length=1)
    answers: Dict[str, StrictInt]

    @field_validator("attemptedAt")
    @classmethod
    def validate_attempted_at(cls, value: str) -> str:
        try:
            datetime.fromisoformat(value.replace("Z", "+00:00"))
        except ValueError as error:
            raise ValueError("Attempt timestamp must be ISO 8601") from error
        return value

    @model_validator(mode="after")
    def validate_attempt(self) -> "LessonAttemptPayload":
        if self.deleted:
            raise ValueError("Lesson attempts are append-only and cannot be deleted")
        grade_lesson_attempt(self.lessonId, self.answers)
        return self

class AIConsentPayload(SyncPayload):
    learnerId: str = Field(min_length=1)
    purpose: Literal["learner_ai_assistance"]
    action: Literal["granted", "revoked"]
    consentVersion: Literal["v1"]

    @model_validator(mode="after")
    def validate_consent_event(self) -> "AIConsentPayload":
        if self.deleted:
            raise ValueError("AI consent history is append-only")
        return self

class OutreachPayload(SyncPayload):
    learnerId: str = Field(min_length=1)
    contactMethod: Literal["call", "whatsapp", "home_visit"]
    reason: str = Field(min_length=1, max_length=1000)
    notes: str = Field(max_length=5000)
    outcome: Literal["resolved", "pending", "escalated"]
    loggedBy: str = Field(min_length=1, max_length=200)

class PushRequest(BaseModel):
    deviceId: str
    clientTimestamp: str
    items: List[PushItem]

class PushAcknowledgement(BaseModel):
    itemId: str
    success: bool
    retryable: bool
    error: Optional[str] = None

class PushResponse(BaseModel):
    processedItemIds: List[str]
    acknowledgements: List[PushAcknowledgement]
    serverCursor: int
    serverTimestamp: str

PAYLOAD_MODELS = {
    "learner": LearnerPayload,
    "batch": BatchPayload,
    "attendanceEvent": AttendancePayload,
    "assessment": AssessmentPayload,
    "lessonAttempt": LessonAttemptPayload,
    "aiConsent": AIConsentPayload,
    "outreachLog": OutreachPayload
}


def _deny_out_of_scope() -> None:
    raise HTTPException(
        status_code=403,
        detail="Access denied for data outside the assigned village"
    )


def _validate_push_scope(
    db: Session,
    user: models.User,
    item: PushItem,
    payload: Dict[str, Any],
    pending_learners: Dict[str, Dict[str, Any]],
    pending_batches: Dict[str, Dict[str, Any]]
) -> None:
    if user.role == "admin":
        return
    village = user.assigned_village
    if not village:
        _deny_out_of_scope()

    entity_type = item.entityType
    entity_id = item.entityId

    if entity_type == "learner":
        existing = db.query(models.Learner).filter(models.Learner.id == entity_id).first()
        if (existing and existing.village != village) or payload["village"] != village:
            _deny_out_of_scope()
        batch_id = payload["batchId"]
        batch = db.query(models.Batch).filter(models.Batch.id == batch_id).first()
        pending_batch = pending_batches.get(batch_id)
        batch_village = batch.village if batch else (
            pending_batch.get("village") if pending_batch else None
        )
        if batch_village != village:
            _deny_out_of_scope()
        return

    if entity_type == "batch":
        existing = db.query(models.Batch).filter(models.Batch.id == entity_id).first()
        if (existing and existing.village != village) or payload["village"] != village:
            _deny_out_of_scope()
        return

    learner_id = payload["learnerId"]
    learner = db.query(models.Learner).filter(models.Learner.id == learner_id).first()
    pending_learner = pending_learners.get(learner_id)
    learner_village = learner.village if learner else (
        pending_learner.get("village") if pending_learner else None
    )
    learner_batch_id = learner.batch_id if learner else (
        pending_learner.get("batchId") if pending_learner else None
    )
    if learner_village != village:
        _deny_out_of_scope()

    if entity_type == "outreachLog":
        existing = db.query(models.OutreachLog).filter(
            models.OutreachLog.id == entity_id
        ).first()
        if existing and existing.learner_id != learner_id:
            _deny_out_of_scope()
        return
    if entity_type == "aiConsent":
        existing = db.query(models.AIConsentEvent).filter(
            models.AIConsentEvent.id == entity_id
        ).first()
        if existing and existing.learner_id != learner_id:
            _deny_out_of_scope()
        return

    batch_id = payload["batchId"]
    batch = db.query(models.Batch).filter(models.Batch.id == batch_id).first()
    pending_batch = pending_batches.get(batch_id)
    batch_village = batch.village if batch else (
        pending_batch.get("village") if pending_batch else None
    )
    if batch_village != village or learner_batch_id != batch_id:
        _deny_out_of_scope()

    if entity_type == "attendanceEvent":
        existing = db.query(models.AttendanceEvent).filter(
            models.AttendanceEvent.id == entity_id
        ).first()
    elif entity_type == "assessment":
        existing = db.query(models.Assessment).filter(
            models.Assessment.id == entity_id
        ).first()
    elif entity_type == "lessonAttempt":
        existing = db.query(models.LessonAttempt).filter(
            models.LessonAttempt.id == entity_id
        ).first()
    else:
        return
    if existing and (
        existing.learner_id != learner_id or existing.batch_id != batch_id
    ):
        _deny_out_of_scope()


def _timestamp_ms(value: Optional[str]) -> int:
    if not value:
        return 0
    try:
        return int(datetime.fromisoformat(value.replace("Z", "+00:00")).timestamp() * 1000)
    except ValueError:
        return 0


def get_next_cursor(db: Session) -> int:
    tracker = db.query(models.SyncCursorTracker).order_by(
        models.SyncCursorTracker.id
    ).first()
    if not tracker:
        tracker = models.SyncCursorTracker(id=1, current_cursor=0)
        db.add(tracker)
        db.flush()
    db.execute(
        update(models.SyncCursorTracker)
        .where(models.SyncCursorTracker.id == tracker.id)
        .values(current_cursor=models.SyncCursorTracker.current_cursor + 1)
    )
    next_cursor = db.scalar(
        select(models.SyncCursorTracker.current_cursor).where(
            models.SyncCursorTracker.id == tracker.id
        )
    )
    if next_cursor is None:
        raise SQLAlchemyError("Unable to allocate synchronization cursor")
    return next_cursor

def merge_learner(existing: models.Learner, payload: Dict[str, Any], cursor: int):
    # Parse timestamps
    try:
        db_ts = json.loads(existing.field_timestamps or "{}")
    except Exception:
        db_ts = {}

    incoming_ts = payload.get("fieldTimestamps") or {}
    merged_ts = dict(db_ts)

    client_field_map = {
        "name": "name",
        "age": "age",
        "gender": "gender",
        "village": "village",
        "phone": "phone",
        "language": "language",
        "baseline_level": "baselineLevel",
        "current_level": "currentLevel",
        "batch_id": "batchId"
    }

    for db_col, client_key in client_field_map.items():
        if client_key not in payload:
            continue
        
        t_db = db_ts.get(client_key) or existing.updated_at
        t_inc = incoming_ts.get(client_key) or payload.get("updatedAt")

        if _timestamp_ms(t_inc) > _timestamp_ms(t_db):
            setattr(existing, db_col, payload[client_key])
            merged_ts[client_key] = t_inc

    if (
        payload.get("deleted") is True
        and _timestamp_ms(payload.get("updatedAt")) >= _timestamp_ms(existing.updated_at)
    ):
        existing.deleted = True

    if _timestamp_ms(payload.get("updatedAt")) > _timestamp_ms(existing.updated_at):
        existing.updated_at = payload["updatedAt"]
    existing.field_timestamps = json.dumps(merged_ts)
    existing.server_cursor = cursor

def merge_batch(existing: models.Batch, payload: Dict[str, Any], cursor: int):
    try:
        db_ts = json.loads(existing.field_timestamps or "{}")
    except Exception:
        db_ts = {}

    incoming_ts = payload.get("fieldTimestamps") or {}
    merged_ts = dict(db_ts)

    client_field_map = {
        "name": "name",
        "village": "village",
        "schedule_description": "scheduleDescription",
        "schedule_days": "scheduleDays",
        "start_time": "startTime",
        "end_time": "endTime",
    }

    for db_col, client_key in client_field_map.items():
        if client_key not in payload:
            continue

        t_db = db_ts.get(client_key) or existing.updated_at
        t_inc = incoming_ts.get(client_key) or payload.get("updatedAt")

        if _timestamp_ms(t_inc) > _timestamp_ms(t_db):
            value = payload[client_key]
            if db_col == "schedule_days":
                value = json.dumps(value or [])
            setattr(existing, db_col, value)
            merged_ts[client_key] = t_inc

    if (
        payload.get("deleted") is True
        and _timestamp_ms(payload.get("updatedAt")) >= _timestamp_ms(existing.updated_at)
    ):
        existing.deleted = True

    if _timestamp_ms(payload.get("updatedAt")) > _timestamp_ms(existing.updated_at):
        existing.updated_at = payload["updatedAt"]
    existing.field_timestamps = json.dumps(merged_ts)
    existing.server_cursor = cursor


class PermanentSyncError(Exception):
    pass


def _assert_same_append_only_record(existing: Any, payload: Dict[str, Any]) -> None:
    field_map = {
        "learnerId": "learner_id",
        "batchId": "batch_id",
        "date": "date",
        "status": "status",
        "markedBy": "marked_by",
        "timestamp": "timestamp",
        "assessedBy": "assessed_by",
        "letterScore": "letter_score",
        "wordScore": "word_score",
        "sentenceScore": "sentence_score",
        "writingScore": "writing_score",
        "numeracyScore": "numeracy_score",
        "totalScore": "total_score",
        "computedLevel": "computed_level",
        "milestoneUnlocked": "milestone_unlocked",
        "notes": "notes",
        "lessonId": "lesson_id",
        "submittedBy": "submitted_by",
        "attemptedAt": "attempted_at",
        "score": "score",
        "totalQuestions": "total_questions",
        "passed": "passed",
        "contactMethod": "contact_method",
        "reason": "reason",
        "outcome": "outcome",
        "loggedBy": "logged_by",
        "purpose": "purpose",
        "action": "action",
        "consentVersion": "consent_version",
        "consentedBy": "consented_by",
        "createdAt": "created_at",
        "updatedAt": "updated_at",
        "deleted": "deleted",
    }
    if any(
        key in payload and getattr(existing, column) != payload[key]
        for key, column in field_map.items()
    ):
        raise PermanentSyncError(
            "An append-only record with this id already exists with different data"
        )
    if "answers" in payload and existing.answers_json != json.dumps(
        payload["answers"], sort_keys=True
    ):
        raise PermanentSyncError(
            "An append-only record with this id already exists with different data"
        )


def _apply_push_item(
    db: Session,
    item: PushItem,
    payload: Dict[str, Any],
    device_id: str,
    cursor: int
) -> None:
    entity_id = item.entityId
    record_device_id = payload.get("deviceId") or device_id

    if item.entityType == "learner":
        batch = db.query(models.Batch).filter(
            models.Batch.id == payload["batchId"]
        ).first()
        if not batch:
            raise PermanentSyncError("Referenced batch does not exist")
        if batch.village != payload["village"]:
            raise PermanentSyncError("Learner village must match its batch")
        existing = db.query(models.Learner).filter(
            models.Learner.id == entity_id
        ).first()
        if existing:
            merge_learner(existing, payload, cursor)
        else:
            db.add(models.Learner(
                id=entity_id,
                name=payload["name"],
                age=payload["age"],
                gender=payload["gender"],
                village=payload["village"],
                phone=payload.get("phone"),
                language=payload["language"],
                baseline_level=payload["baselineLevel"],
                current_level=payload["currentLevel"],
                batch_id=payload["batchId"],
                created_at=payload["createdAt"],
                updated_at=payload["updatedAt"],
                device_id=record_device_id,
                deleted=payload["deleted"],
                field_timestamps=json.dumps(payload["fieldTimestamps"]),
                server_cursor=cursor
            ))
        return

    if item.entityType == "batch":
        existing = db.query(models.Batch).filter(
            models.Batch.id == entity_id
        ).first()
        if existing:
            merge_batch(existing, payload, cursor)
        else:
            db.add(models.Batch(
                id=entity_id,
                name=payload["name"],
                village=payload["village"],
                volunteer_id=payload["volunteerId"],
                schedule_description=payload["scheduleDescription"],
                schedule_days=json.dumps(payload.get("scheduleDays") or []),
                start_time=payload.get("startTime"),
                end_time=payload.get("endTime"),
                created_at=payload["createdAt"],
                updated_at=payload["updatedAt"],
                device_id=record_device_id,
                deleted=payload["deleted"],
                field_timestamps=json.dumps(payload.get("fieldTimestamps") or {}),
                server_cursor=cursor
            ))
        return

    learner = db.query(models.Learner).filter(
        models.Learner.id == payload["learnerId"]
    ).first()
    if not learner:
        raise PermanentSyncError("Referenced learner does not exist")
    if item.entityType not in {"outreachLog", "aiConsent"}:
        batch = db.query(models.Batch).filter(
            models.Batch.id == payload["batchId"]
        ).first()
        if not batch or learner.batch_id != batch.id:
            raise PermanentSyncError("Referenced learner and batch do not match")

    record_types = {
        "attendanceEvent": models.AttendanceEvent,
        "assessment": models.Assessment,
        "lessonAttempt": models.LessonAttempt,
        "aiConsent": models.AIConsentEvent,
        "outreachLog": models.OutreachLog,
    }
    record_type = record_types[item.entityType]
    existing = db.query(record_type).filter(record_type.id == entity_id).first()
    if existing:
        _assert_same_append_only_record(existing, payload)
        return

    common = {
        "id": entity_id,
        "learner_id": payload["learnerId"],
        "created_at": payload["createdAt"],
        "updated_at": payload["updatedAt"],
        "device_id": record_device_id,
        "deleted": payload["deleted"],
        "server_cursor": cursor,
    }
    if item.entityType == "attendanceEvent":
        db.add(models.AttendanceEvent(
            **common,
            batch_id=payload["batchId"],
            date=payload["date"],
            status=payload["status"],
            marked_by=payload["markedBy"],
            timestamp=payload["timestamp"]
        ))
    elif item.entityType == "assessment":
        db.add(models.Assessment(
            **common,
            batch_id=payload["batchId"],
            assessed_by=payload["assessedBy"],
            date=payload["date"],
            letter_score=payload["letterScore"],
            word_score=payload["wordScore"],
            sentence_score=payload["sentenceScore"],
            writing_score=payload["writingScore"],
            numeracy_score=payload["numeracyScore"],
            total_score=payload["totalScore"],
            computed_level=payload["computedLevel"],
            milestone_unlocked=payload.get("milestoneUnlocked"),
            notes=payload.get("notes")
        ))
    elif item.entityType == "lessonAttempt":
        db.add(models.LessonAttempt(
            **common,
            batch_id=payload["batchId"],
            lesson_id=payload["lessonId"],
            submitted_by=payload["submittedBy"],
            attempted_at=payload["attemptedAt"],
            answers_json=json.dumps(payload["answers"], sort_keys=True),
            score=payload["score"],
            total_questions=payload["totalQuestions"],
            passed=payload["passed"]
        ))
    elif item.entityType == "aiConsent":
        db.add(models.AIConsentEvent(
            **common,
            purpose=payload["purpose"],
            action=payload["action"],
            consent_version=payload["consentVersion"],
            consented_by=payload["consentedBy"],
            recorded_at=datetime.now(timezone.utc).isoformat()
        ))
    else:
        db.add(models.OutreachLog(
            **common,
            contact_method=payload["contactMethod"],
            reason=payload["reason"],
            notes=payload["notes"],
            outcome=payload["outcome"],
            logged_by=payload["loggedBy"]
        ))


@router.post("/push", response_model=PushResponse)
def push_changes(
    req: PushRequest,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(auth.require_authenticated_user)
):
    processed_ids: List[str] = []
    acknowledgements: List[PushAcknowledgement] = []
    current_cursor = db.query(models.SyncCursorTracker).first()
    current_cursor_value = current_cursor.current_cursor if current_cursor else 0

    id_counts: Dict[str, int] = {}
    for item in req.items:
        id_counts[item.id] = id_counts.get(item.id, 0) + 1

    validated_payloads: List[Optional[Dict[str, Any]]] = []
    validation_errors: List[Optional[str]] = []
    for item in req.items:
        if id_counts[item.id] > 1:
            validated_payloads.append(None)
            validation_errors.append("Operation id must be unique within a push request")
            continue
        payload_model = PAYLOAD_MODELS.get(item.entityType)
        if not payload_model:
            validated_payloads.append(None)
            validation_errors.append("Unsupported entity type")
            continue
        if item.operation not in {"create", "update", "delete"}:
            validated_payloads.append(None)
            validation_errors.append("Unsupported operation")
            continue
        try:
            payload = payload_model.model_validate(item.payload).model_dump()
            if item.entityType == "batch":
                for optional_field in ("scheduleDays", "startTime", "endTime"):
                    if optional_field not in item.payload:
                        payload.pop(optional_field, None)
            if item.entityType == "lessonAttempt":
                score, total_questions, passed = grade_lesson_attempt(
                    payload["lessonId"], payload["answers"]
                )
                payload.update({
                    "submittedBy": current_user.full_name,
                    "score": score,
                    "totalQuestions": total_questions,
                    "passed": passed,
                })
            if item.entityType == "aiConsent":
                payload["consentedBy"] = current_user.id
            if item.entityType == "learner" and "phone" not in item.payload:
                payload.pop("phone", None)
            if payload["id"] != item.entityId:
                raise ValueError("Entity id does not match payload id")
            if item.operation == "delete" and not payload["deleted"]:
                raise ValueError("Delete operations must carry a soft-delete tombstone")
            if item.entityType in {"attendanceEvent", "assessment", "lessonAttempt", "aiConsent", "outreachLog"} and item.operation != "create":
                raise ValueError("Append-only records only support create operations")
            validated_payloads.append(payload)
            validation_errors.append(None)
        except (ValidationError, ValueError):
            validated_payloads.append(None)
            validation_errors.append("Payload validation failed")

    pending_learners = {
        item.entityId: payload
        for item, payload in zip(req.items, validated_payloads)
        if item.entityType == "learner" and payload is not None
    }
    pending_batches = {
        item.entityId: payload
        for item, payload in zip(req.items, validated_payloads)
        if item.entityType == "batch" and payload is not None
    }

    entries = list(zip(req.items, validated_payloads, validation_errors))
    entries.sort(key=lambda entry: {
        "batch": 0,
        "learner": 1,
        "attendanceEvent": 2,
        "assessment": 2,
        "lessonAttempt": 2,
        "aiConsent": 2,
        "outreachLog": 2,
    }.get(entry[0].entityType, 3))

    for item, payload, validation_error in entries:
        if validation_error or payload is None:
            acknowledgements.append(PushAcknowledgement(
                itemId=item.id,
                success=False,
                retryable=False,
                error=validation_error or "Payload validation failed"
            ))
            continue

        try:
            _validate_push_scope(
                db, current_user, item, payload, pending_learners, pending_batches
            )
        except HTTPException as error:
            acknowledgements.append(PushAcknowledgement(
                itemId=item.id,
                success=False,
                retryable=False,
                error=error.detail
            ))
            continue

        fingerprint_value = json.dumps({
            "entityType": item.entityType,
            "entityId": item.entityId,
            "operation": item.operation,
            "payload": payload
        }, sort_keys=True, separators=(",", ":"))
        fingerprint = hashlib.sha256(fingerprint_value.encode("utf-8")).hexdigest()
        previous = db.query(models.ProcessedSyncOperation).filter(
            models.ProcessedSyncOperation.id == item.id
        ).first()
        if previous:
            if (
                previous.entity_type == item.entityType
                and previous.entity_id == item.entityId
                and previous.fingerprint == fingerprint
            ):
                processed_ids.append(item.id)
                acknowledgements.append(PushAcknowledgement(
                    itemId=item.id, success=True, retryable=False
                ))
            else:
                acknowledgements.append(PushAcknowledgement(
                    itemId=item.id,
                    success=False,
                    retryable=False,
                    error="Operation id was already used for a different operation"
                ))
            continue

        try:
            current_cursor_value = get_next_cursor(db)
            _apply_push_item(db, item, payload, req.deviceId, current_cursor_value)
            db.add(models.ProcessedSyncOperation(
                id=item.id,
                user_id=current_user.id,
                entity_type=item.entityType,
                entity_id=item.entityId,
                fingerprint=fingerprint
            ))
            db.commit()
            processed_ids.append(item.id)
            acknowledgements.append(PushAcknowledgement(
                itemId=item.id, success=True, retryable=False
            ))
        except PermanentSyncError as error:
            db.rollback()
            acknowledgements.append(PushAcknowledgement(
                itemId=item.id,
                success=False,
                retryable=False,
                error=str(error)
            ))
        except SQLAlchemyError:
            db.rollback()
            logger.exception("Failed to process synchronization operation %s", item.id)
            acknowledgements.append(PushAcknowledgement(
                itemId=item.id,
                success=False,
                retryable=True,
                error="Temporary server error processing operation"
            ))
        except Exception:
            db.rollback()
            logger.exception("Unexpected error processing synchronization operation %s", item.id)
            acknowledgements.append(PushAcknowledgement(
                itemId=item.id,
                success=False,
                retryable=False,
                error="Unexpected server error processing operation"
            ))

    request_order = {item.id: index for index, item in enumerate(req.items)}
    acknowledgements.sort(key=lambda ack: request_order.get(ack.itemId, len(req.items)))
    return PushResponse(
        processedItemIds=processed_ids,
        acknowledgements=acknowledgements,
        serverCursor=current_cursor_value,
        serverTimestamp=datetime.utcnow().isoformat()
    )

@router.get("/pull")
def pull_changes(
    since: int = 0,
    deviceId: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(auth.require_authenticated_user)
):
    tracker = db.query(models.SyncCursorTracker).order_by(
        models.SyncCursorTracker.id
    ).first()
    max_cursor = tracker.current_cursor if tracker else 0

    # Retrieve all entities modified or created with server_cursor > since
    learners_query = db.query(models.Learner).filter(models.Learner.server_cursor > since).all()
    batches_query = db.query(models.Batch).filter(models.Batch.server_cursor > since).all()
    events_query = db.query(models.AttendanceEvent).filter(models.AttendanceEvent.server_cursor > since).all()
    assessments_query = db.query(models.Assessment).filter(models.Assessment.server_cursor > since).all()
    lesson_attempts_query = db.query(models.LessonAttempt).filter(
        models.LessonAttempt.server_cursor > since
    ).all()
    ai_consent_events_query = db.query(models.AIConsentEvent).filter(
        models.AIConsentEvent.server_cursor > since
    ).all()
    outreach_query = db.query(models.OutreachLog).filter(models.OutreachLog.server_cursor > since).all()

    if current_user.role != "admin":
        village = current_user.assigned_village
        if not village:
            _deny_out_of_scope()
        learners_query = [learner for learner in learners_query if learner.village == village]
        batches_query = [batch for batch in batches_query if batch.village == village]
        learner_ids = {
            row[0] for row in db.query(models.Learner.id).filter(
                models.Learner.village == village
            ).all()
        }
        batch_ids = {
            row[0] for row in db.query(models.Batch.id).filter(
                models.Batch.village == village
            ).all()
        }
        events_query = [
            event for event in events_query
            if event.learner_id in learner_ids and event.batch_id in batch_ids
        ]
        assessments_query = [
            assessment for assessment in assessments_query
            if assessment.learner_id in learner_ids
        ]
        lesson_attempts_query = [
            attempt for attempt in lesson_attempts_query
            if attempt.learner_id in learner_ids and attempt.batch_id in batch_ids
        ]
        ai_consent_events_query = [
            event for event in ai_consent_events_query
            if event.learner_id in learner_ids
        ]
        outreach_query = [
            outreach for outreach in outreach_query
            if outreach.learner_id in learner_ids
        ]

    # Format for client
    learners_list = []
    for l in learners_query:
        try:
            ft = json.loads(l.field_timestamps or "{}")
        except Exception:
            ft = {}
        learners_list.append({
            "id": l.id,
            "name": l.name,
            "age": l.age,
            "gender": l.gender,
            "village": l.village,
            "phone": l.phone,
            "language": l.language,
            "baselineLevel": l.baseline_level,
            "currentLevel": l.current_level,
            "batchId": l.batch_id,
            "createdAt": l.created_at,
            "updatedAt": l.updated_at,
            "deviceId": l.device_id,
            "deleted": l.deleted,
            "fieldTimestamps": ft
        })

    batches_list = []
    for b in batches_query:
        try:
            ft = json.loads(b.field_timestamps or "{}")
        except Exception:
            ft = {}
        batches_list.append({
            "id": b.id,
            "name": b.name,
            "village": b.village,
            "volunteerId": b.volunteer_id,
            "scheduleDescription": b.schedule_description,
            "scheduleDays": json.loads(b.schedule_days or "[]"),
            "startTime": b.start_time,
            "endTime": b.end_time,
            "createdAt": b.created_at,
            "updatedAt": b.updated_at,
            "deviceId": b.device_id,
            "deleted": b.deleted,
            "fieldTimestamps": ft
        })

    events_list = [
        {
            "id": e.id,
            "learnerId": e.learner_id,
            "batchId": e.batch_id,
            "date": e.date,
            "status": e.status,
            "markedBy": e.marked_by,
            "timestamp": e.timestamp,
            "createdAt": e.created_at,
            "updatedAt": e.updated_at,
            "deviceId": e.device_id,
            "deleted": e.deleted
        }
        for e in events_query
    ]

    assessments_list = [
        {
            "id": a.id,
            "learnerId": a.learner_id,
            "batchId": a.batch_id,
            "assessedBy": a.assessed_by,
            "date": a.date,
            "letterScore": a.letter_score,
            "wordScore": a.word_score,
            "sentenceScore": a.sentence_score,
            "writingScore": a.writing_score,
            "numeracyScore": a.numeracy_score,
            "totalScore": a.total_score,
            "computedLevel": a.computed_level,
            "milestoneUnlocked": a.milestone_unlocked,
            "notes": a.notes,
            "createdAt": a.created_at,
            "updatedAt": a.updated_at,
            "deviceId": a.device_id,
            "deleted": a.deleted
        }
        for a in assessments_query
    ]

    lesson_attempts_list = [
        {
            "id": attempt.id,
            "learnerId": attempt.learner_id,
            "batchId": attempt.batch_id,
            "lessonId": attempt.lesson_id,
            "submittedBy": attempt.submitted_by,
            "attemptedAt": attempt.attempted_at,
            "answers": json.loads(attempt.answers_json),
            "score": attempt.score,
            "totalQuestions": attempt.total_questions,
            "passed": attempt.passed,
            "createdAt": attempt.created_at,
            "updatedAt": attempt.updated_at,
            "deviceId": attempt.device_id,
            "deleted": attempt.deleted
        }
        for attempt in lesson_attempts_query
    ]

    ai_consent_events_list = [
        {
            "id": event.id,
            "learnerId": event.learner_id,
            "purpose": event.purpose,
            "action": event.action,
            "consentVersion": event.consent_version,
            "consentedBy": event.consented_by,
            "recordedAt": event.recorded_at,
            "createdAt": event.created_at,
            "updatedAt": event.updated_at,
            "deviceId": event.device_id,
            "deleted": event.deleted
        }
        for event in ai_consent_events_query
    ]

    outreach_list = [
        {
            "id": o.id,
            "learnerId": o.learner_id,
            "contactMethod": o.contact_method,
            "reason": o.reason,
            "notes": o.notes,
            "outcome": o.outcome,
            "loggedBy": o.logged_by,
            "createdAt": o.created_at,
            "updatedAt": o.updated_at,
            "deviceId": o.device_id,
            "deleted": o.deleted
        }
        for o in outreach_query
    ]

    return {
        "newCursor": max_cursor,
        "serverTimestamp": datetime.utcnow().isoformat(),
        "changes": {
            "learners": learners_list,
            "batches": batches_list,
            "attendanceEvents": events_list,
            "assessments": assessments_list,
            "lessonAttempts": lesson_attempts_list,
            "aiConsentEvents": ai_consent_events_list,
            "outreachLogs": outreach_list
        }
    }
