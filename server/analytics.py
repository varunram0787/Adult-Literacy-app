import io
import csv
from datetime import date, datetime, timedelta, timezone
from typing import Dict, Any, List
from fastapi import APIRouter, Depends
from fastapi.responses import Response
from sqlalchemy.orm import Session
from database import get_db
import models
import auth

router = APIRouter(
    prefix="/api/admin",
    tags=["admin"],
    dependencies=[Depends(auth.require_admin)]
)

def _spreadsheet_safe(value: Any) -> Any:
    if not isinstance(value, str):
        return value
    if value.lstrip(" \t\r\n").startswith(("=", "+", "-", "@")):
        return "'" + value
    return value


def _timestamp_key(timestamp: str, record_id: str) -> tuple[float, str]:
    try:
        parsed = datetime.fromisoformat(timestamp.replace("Z", "+00:00"))
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=timezone.utc)
        return parsed.timestamp(), record_id
    except (AttributeError, TypeError, ValueError, OverflowError):
        return float("-inf"), record_id


def _latest_attendance(events: List[models.AttendanceEvent]) -> List[models.AttendanceEvent]:
    latest: Dict[tuple[str, str, str], models.AttendanceEvent] = {}
    for event in events:
        key = (event.learner_id, event.batch_id, event.date)
        existing = latest.get(key)
        if not existing or _timestamp_key(event.timestamp, event.id) > _timestamp_key(
            existing.timestamp, existing.id
        ):
            latest[key] = event
    return list(latest.values())


def _learner_is_at_risk(
    learner: models.Learner,
    learner_events: List[models.AttendanceEvent],
    sessions_by_batch: Dict[str, set[str]],
    reference_date: date,
) -> bool:
    learner_events = [
        event for event in learner_events
        if event.batch_id == learner.batch_id and not event.deleted
    ]
    enrollment_date = (learner.created_at or "")[:10]
    sessions = sorted(
        session_date
        for session_date in sessions_by_batch.get(learner.batch_id, set())
        if session_date <= reference_date.isoformat()
        and (not enrollment_date or session_date >= enrollment_date)
    )
    if not sessions:
        return False

    marks_by_date = {event.date: event for event in learner_events}
    consecutive_absences = 0
    for session_date in reversed(sessions):
        if marks_by_date.get(session_date) and marks_by_date[session_date].status == "present":
            break
        consecutive_absences += 1

    start_14_days = (reference_date - timedelta(days=13)).isoformat()
    start_7_days = (reference_date - timedelta(days=6)).isoformat()
    sessions_14_days = [
        session_date for session_date in sessions
        if start_14_days <= session_date <= reference_date.isoformat()
    ]
    sessions_7_days = [
        session_date for session_date in sessions
        if start_7_days <= session_date <= reference_date.isoformat()
    ]
    present_14_days = sum(
        marks_by_date.get(session_date) is not None
        and marks_by_date[session_date].status == "present"
        for session_date in sessions_14_days
    )
    present_7_days = sum(
        marks_by_date.get(session_date) is not None
        and marks_by_date[session_date].status == "present"
        for session_date in sessions_7_days
    )

    return (
        consecutive_absences >= 3
        or (
            len(sessions_14_days) >= 2
            and present_14_days / len(sessions_14_days) < 0.5
        )
        or (bool(sessions_7_days) and present_7_days == 0)
    )


def _build_analytics(
    learners: List[models.Learner],
    batches: List[models.Batch],
    events: List[models.AttendanceEvent],
    assessments: List[models.Assessment],
    reference_date: date | None = None,
) -> Dict[str, Any]:
    reference_date = reference_date or datetime.now(timezone.utc).date()
    latest_events = _latest_attendance(events)
    active_learners = [learner for learner in learners if not learner.deleted]
    active_batches = [batch for batch in batches if not batch.deleted]
    active_learner_ids = {learner.id for learner in active_learners}
    active_batch_ids = {batch.id for batch in active_batches}
    batch_by_id = {batch.id: batch for batch in active_batches}

    level_names = {
        0: "Level 0: Non-reader",
        1: "Level 1: Letter Recognition",
        2: "Level 2: Word Reading",
        3: "Level 3: Sentence Reading",
        4: "Level 4: Paragraphs Mastery",
    }
    level_counts = {level: 0 for level in level_names}
    for learner in active_learners:
        if learner.current_level in level_counts:
            level_counts[learner.current_level] += 1
    level_funnel = [
        {"level": f"L{level}", "count": level_counts[level], "name": label}
        for level, label in level_names.items()
    ]

    learner_villages: Dict[str, int] = {}
    for learner in active_learners:
        village = learner.village or (
            batch_by_id.get(learner.batch_id).village
            if learner.batch_id in batch_by_id else "Unknown"
        )
        learner_villages[village] = learner_villages.get(village, 0) + 1

    village_rows: Dict[str, Dict[str, int]] = {
        village: {"present": 0, "records": 0, "learners": count}
        for village, count in learner_villages.items()
    }
    batch_rows: Dict[str, Dict[str, int]] = {
        batch.id: {"present": 0, "records": 0, "learners": 0}
        for batch in active_batches
    }
    for learner in active_learners:
        if learner.batch_id in batch_rows:
            batch_rows[learner.batch_id]["learners"] += 1

    total_present = 0
    sessions_by_batch: Dict[str, set[str]] = {}
    learner_events: Dict[str, List[models.AttendanceEvent]] = {}
    volunteer_sessions: Dict[str, set[tuple[str, str]]] = {}
    volunteer_assessments: Dict[str, int] = {}
    for event in latest_events:
        if (
            event.deleted
            or event.batch_id not in active_batch_ids
            or event.learner_id not in active_learner_ids
        ):
            continue
        learner_events.setdefault(event.learner_id, []).append(event)
        sessions_by_batch.setdefault(event.batch_id, set()).add(event.date)
        batch = batch_by_id[event.batch_id]
        village = batch.village
        stats = village_rows.setdefault(
            village, {"present": 0, "records": 0, "learners": 0}
        )
        stats["records"] += 1
        batch_stats = batch_rows[event.batch_id]
        batch_stats["records"] += 1
        if event.status == "present":
            stats["present"] += 1
            batch_stats["present"] += 1
            total_present += 1
        volunteer = event.marked_by or "Unknown volunteer"
        volunteer_sessions.setdefault(volunteer, set()).add(
            (event.batch_id, event.date)
        )

    for assessment in assessments:
        if (
            assessment.deleted
            or assessment.batch_id not in active_batch_ids
            or assessment.learner_id not in active_learner_ids
        ):
            continue
        volunteer = assessment.assessed_by or "Unknown volunteer"
        volunteer_assessments[volunteer] = volunteer_assessments.get(volunteer, 0) + 1

    volunteer_names = set(volunteer_sessions) | set(volunteer_assessments)
    volunteer_activity = [
        {
            "volunteer": name,
            "sessions": len(volunteer_sessions.get(name, set())),
            "assessments": volunteer_assessments.get(name, 0),
        }
        for name in sorted(volunteer_names)
    ]

    at_risk_count = sum(
        _learner_is_at_risk(
            learner,
            learner_events.get(learner.id, []),
            sessions_by_batch,
            reference_date,
        )
        for learner in active_learners
    )

    def attendance_rate(present: int, records: int) -> int | None:
        return round(present / records * 100) if records else None

    village_attendance = [
        {
            "village": village,
            "rate": attendance_rate(stats["present"], stats["records"]),
            "learners": stats["learners"],
            "attendanceRecords": stats["records"],
        }
        for village, stats in sorted(village_rows.items())
    ]
    batch_attendance = [
        {
            "batchId": batch.id,
            "batch": batch.name,
            "village": batch.village,
            "rate": attendance_rate(
                batch_rows[batch.id]["present"], batch_rows[batch.id]["records"]
            ),
            "learners": batch_rows[batch.id]["learners"],
            "attendanceRecords": batch_rows[batch.id]["records"],
        }
        for batch in active_batches
    ]

    return {
        "totalLearners": len(active_learners),
        "overallAttendanceRate": attendance_rate(total_present, sum(
            row["records"] for row in village_rows.values()
        )),
        "attendanceRecords": sum(row["records"] for row in village_rows.values()),
        "assessmentCount": sum(
            not assessment.deleted
            and assessment.batch_id in active_batch_ids
            and assessment.learner_id in active_learner_ids
            for assessment in assessments
        ),
        "atRiskCount": at_risk_count,
        "totalBatches": len(active_batches),
        "levelFunnel": level_funnel,
        "villageAttendance": village_attendance,
        "batchAttendance": batch_attendance,
        "volunteerActivity": volunteer_activity,
        "attendanceMethod": "Latest non-deleted mark per learner, batch, and date",
        "riskRule": (
            "Three consecutive missed sessions, under 50% attendance in the last "
            "14 calendar days with at least two sessions, or no attendance in the "
            "last seven days when sessions occurred"
        ),
        "calculatedAt": datetime.now(timezone.utc).isoformat(),
    }


@router.get("/analytics")
def get_analytics(db: Session = Depends(get_db)):
    learners = db.query(models.Learner).filter(models.Learner.deleted == False).all()
    batches = db.query(models.Batch).filter(models.Batch.deleted == False).all()
    events = db.query(models.AttendanceEvent).filter(models.AttendanceEvent.deleted == False).all()
    assessments = db.query(models.Assessment).filter(models.Assessment.deleted == False).all()
    return _build_analytics(learners, batches, events, assessments)

@router.get("/export/learners.csv")
def export_learners_csv(db: Session = Depends(get_db)):
    learners = db.query(models.Learner).filter(models.Learner.deleted == False).all()
    batches = {b.id: b.name for b in db.query(models.Batch).all()}

    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow([
        "Learner ID", "Full Name", "Age", "Gender", "Village",
        "Phone", "Primary Language", "Baseline Level", "Current Level",
        "Batch Name", "Created At"
    ])

    for l in learners:
        writer.writerow([
            _spreadsheet_safe(l.id), _spreadsheet_safe(l.name), l.age,
            _spreadsheet_safe(l.gender), _spreadsheet_safe(l.village),
            _spreadsheet_safe(l.phone or ""), _spreadsheet_safe(l.language),
            l.baseline_level, l.current_level,
            _spreadsheet_safe(batches.get(l.batch_id, "Unknown")),
            _spreadsheet_safe(l.created_at)
        ])

    return Response(
        content=output.getvalue(),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=learners_export.csv"}
    )

@router.get("/export/attendance.csv")
def export_attendance_csv(db: Session = Depends(get_db)):
    events = db.query(models.AttendanceEvent).filter(models.AttendanceEvent.deleted == False).all()
    learners = {l.id: l.name for l in db.query(models.Learner).all()}
    batches = {b.id: b.name for b in db.query(models.Batch).all()}

    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow([
        "Event ID", "Date", "Learner Name", "Batch Name",
        "Status", "Marked By", "Timestamp"
    ])

    for ev in events:
        writer.writerow([
            _spreadsheet_safe(ev.id), _spreadsheet_safe(ev.date),
            _spreadsheet_safe(learners.get(ev.learner_id, "Unknown")),
            _spreadsheet_safe(batches.get(ev.batch_id, "Unknown")),
            _spreadsheet_safe(ev.status),
            _spreadsheet_safe(ev.marked_by), _spreadsheet_safe(ev.timestamp)
        ])

    return Response(
        content=output.getvalue(),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=attendance_export.csv"}
    )
