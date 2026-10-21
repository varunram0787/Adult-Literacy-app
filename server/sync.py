import json
from datetime import datetime
from typing import List, Dict, Any, Optional
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session
from database import get_db
import models

router = APIRouter(prefix="/api/sync", tags=["sync"])

class PushItem(BaseModel):
    id: str
    entityType: str # 'learner' | 'batch' | 'attendanceEvent' | 'assessment' | 'outreachLog'
    entityId: str
    operation: str # 'create' | 'update' | 'delete'
    payload: Dict[str, Any]
    clientTimestamp: Optional[str] = None
    retryCount: Optional[int] = 0

class PushRequest(BaseModel):
    deviceId: str
    clientTimestamp: str
    items: List[PushItem]

class PushResponse(BaseModel):
    processedItemIds: List[str]
    serverCursor: int
    serverTimestamp: str

def get_next_cursor(db: Session) -> int:
    tracker = db.query(models.SyncCursorTracker).first()
    if not tracker:
        tracker = models.SyncCursorTracker(current_cursor=1)
        db.add(tracker)
        db.commit()
        return 1
    tracker.current_cursor += 1
    db.commit()
    return tracker.current_cursor

def merge_learner(existing: models.Learner, payload: Dict[str, Any], cursor: int):
    # Parse timestamps
    try:
        db_ts = json.loads(existing.field_timestamps or "{}")
    except Exception:
        db_ts = {}

    incoming_ts = payload.get("fieldTimestamps") or {}
    merged_ts = dict(db_ts)

    fields = ["name", "age", "gender", "village", "phone", "language", "current_level", "batch_id"]
    client_field_map = {
        "name": "name",
        "age": "age",
        "gender": "gender",
        "village": "village",
        "phone": "phone",
        "language": "language",
        "current_level": "currentLevel",
        "batch_id": "batchId"
    }

    for db_col, client_key in client_field_map.items():
        if client_key not in payload:
            continue
        
        t_db = db_ts.get(client_key) or existing.updated_at or "1970-01-01T00:00:00Z"
        t_inc = incoming_ts.get(client_key) or payload.get("updatedAt") or "1970-01-01T00:00:00Z"

        if t_inc >= t_db:
            setattr(existing, db_col, payload[client_key])
            merged_ts[client_key] = t_inc

    # Soft delete check
    if payload.get("deleted") is not None:
        if payload.get("updatedAt", "") >= (existing.updated_at or ""):
            existing.deleted = bool(payload["deleted"])

    # Update overall timestamp and cursor
    max_updated = max(existing.updated_at or "", payload.get("updatedAt", ""))
    existing.updated_at = max_updated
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
        "schedule_description": "scheduleDescription"
    }

    for db_col, client_key in client_field_map.items():
        if client_key not in payload:
            continue

        t_db = db_ts.get(client_key) or existing.updated_at or "1970-01-01T00:00:00Z"
        t_inc = incoming_ts.get(client_key) or payload.get("updatedAt") or "1970-01-01T00:00:00Z"

        if t_inc >= t_db:
            setattr(existing, db_col, payload[client_key])
            merged_ts[client_key] = t_inc

    if payload.get("deleted") is not None:
        if payload.get("updatedAt", "") >= (existing.updated_at or ""):
            existing.deleted = bool(payload["deleted"])

    max_updated = max(existing.updated_at or "", payload.get("updatedAt", ""))
    existing.updated_at = max_updated
    existing.field_timestamps = json.dumps(merged_ts)
    existing.server_cursor = cursor

@router.post("/push", response_model=PushResponse)
def push_changes(req: PushRequest, db: Session = Depends(get_db)):
    processed_ids: List[str] = []
    current_cursor = get_next_cursor(db)

    for item in req.items:
        payload = item.payload
        entity_type = item.entityType
        entity_id = item.entityId

        try:
            if entity_type == "learner":
                existing = db.query(models.Learner).filter(models.Learner.id == entity_id).first()
                if existing:
                    merge_learner(existing, payload, current_cursor)
                else:
                    field_ts = payload.get("fieldTimestamps") or {}
                    learner = models.Learner(
                        id=entity_id,
                        name=payload.get("name", "Unnamed"),
                        age=int(payload.get("age", 25)),
                        gender=payload.get("gender", "female"),
                        village=payload.get("village", ""),
                        phone=payload.get("phone"),
                        language=payload.get("language", "kn"),
                        baseline_level=int(payload.get("baselineLevel", 0)),
                        current_level=int(payload.get("currentLevel", 0)),
                        batch_id=payload.get("batchId", ""),
                        created_at=payload.get("createdAt", datetime.utcnow().isoformat()),
                        updated_at=payload.get("updatedAt", datetime.utcnow().isoformat()),
                        device_id=payload.get("deviceId", req.deviceId),
                        deleted=bool(payload.get("deleted", False)),
                        field_timestamps=json.dumps(field_ts),
                        server_cursor=current_cursor
                    )
                    db.add(learner)

            elif entity_type == "batch":
                existing = db.query(models.Batch).filter(models.Batch.id == entity_id).first()
                if existing:
                    merge_batch(existing, payload, current_cursor)
                else:
                    field_ts = payload.get("fieldTimestamps") or {}
                    batch = models.Batch(
                        id=entity_id,
                        name=payload.get("name", ""),
                        village=payload.get("village", ""),
                        volunteer_id=payload.get("volunteerId", "volunteer"),
                        schedule_description=payload.get("scheduleDescription", ""),
                        created_at=payload.get("createdAt", datetime.utcnow().isoformat()),
                        updated_at=payload.get("updatedAt", datetime.utcnow().isoformat()),
                        device_id=payload.get("deviceId", req.deviceId),
                        deleted=bool(payload.get("deleted", False)),
                        field_timestamps=json.dumps(field_ts),
                        server_cursor=current_cursor
                    )
                    db.add(batch)

            elif entity_type == "attendanceEvent":
                # Deduplicate by UUID
                existing = db.query(models.AttendanceEvent).filter(models.AttendanceEvent.id == entity_id).first()
                if not existing:
                    event = models.AttendanceEvent(
                        id=entity_id,
                        learner_id=payload.get("learnerId"),
                        batch_id=payload.get("batchId"),
                        date=payload.get("date"),
                        status=payload.get("status", "present"),
                        marked_by=payload.get("markedBy", "Volunteer"),
                        timestamp=payload.get("timestamp", datetime.utcnow().isoformat()),
                        created_at=payload.get("createdAt", datetime.utcnow().isoformat()),
                        updated_at=payload.get("updatedAt", datetime.utcnow().isoformat()),
                        device_id=payload.get("deviceId", req.deviceId),
                        deleted=bool(payload.get("deleted", False)),
                        server_cursor=current_cursor
                    )
                    db.add(event)

            elif entity_type == "assessment":
                existing = db.query(models.Assessment).filter(models.Assessment.id == entity_id).first()
                if not existing:
                    assessment = models.Assessment(
                        id=entity_id,
                        learner_id=payload.get("learnerId"),
                        batch_id=payload.get("batchId"),
                        assessed_by=payload.get("assessedBy", "Volunteer"),
                        date=payload.get("date"),
                        letter_score=int(payload.get("letterScore", 0)),
                        word_score=int(payload.get("wordScore", 0)),
                        sentence_score=int(payload.get("sentenceScore", 0)),
                        writing_score=int(payload.get("writingScore", 0)),
                        numeracy_score=int(payload.get("numeracyScore", 0)),
                        total_score=int(payload.get("totalScore", 0)),
                        computed_level=int(payload.get("computedLevel", 0)),
                        milestone_unlocked=payload.get("milestoneUnlocked"),
                        notes=payload.get("notes"),
                        created_at=payload.get("createdAt", datetime.utcnow().isoformat()),
                        updated_at=payload.get("updatedAt", datetime.utcnow().isoformat()),
                        device_id=payload.get("deviceId", req.deviceId),
                        deleted=bool(payload.get("deleted", False)),
                        server_cursor=current_cursor
                    )
                    db.add(assessment)

            elif entity_type == "outreachLog":
                existing = db.query(models.OutreachLog).filter(models.OutreachLog.id == entity_id).first()
                if not existing:
                    outreach = models.OutreachLog(
                        id=entity_id,
                        learner_id=payload.get("learnerId"),
                        contact_method=payload.get("contactMethod", "call"),
                        reason=payload.get("reason", ""),
                        notes=payload.get("notes", ""),
                        outcome=payload.get("outcome", "resolved"),
                        logged_by=payload.get("loggedBy", "Volunteer"),
                        created_at=payload.get("createdAt", datetime.utcnow().isoformat()),
                        updated_at=payload.get("updatedAt", datetime.utcnow().isoformat()),
                        device_id=payload.get("deviceId", req.deviceId),
                        deleted=bool(payload.get("deleted", False)),
                        server_cursor=current_cursor
                    )
                    db.add(outreach)

            db.commit()
            processed_ids.append(item.id)

        except Exception as err:
            db.rollback()
            print(f"Error processing outbox item {item.id}: {err}")

    return PushResponse(
        processedItemIds=processed_ids,
        serverCursor=current_cursor,
        serverTimestamp=datetime.utcnow().isoformat()
    )

@router.get("/pull")
def pull_changes(since: int = 0, deviceId: Optional[str] = None, db: Session = Depends(get_db)):
    tracker = db.query(models.SyncCursorTracker).first()
    max_cursor = tracker.current_cursor if tracker else 0

    # Retrieve all entities modified or created with server_cursor > since
    learners_query = db.query(models.Learner).filter(models.Learner.server_cursor > since).all()
    batches_query = db.query(models.Batch).filter(models.Batch.server_cursor > since).all()
    events_query = db.query(models.AttendanceEvent).filter(models.AttendanceEvent.server_cursor > since).all()
    assessments_query = db.query(models.Assessment).filter(models.Assessment.server_cursor > since).all()
    outreach_query = db.query(models.OutreachLog).filter(models.OutreachLog.server_cursor > since).all()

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
            "outreachLogs": outreach_list
        }
    }
