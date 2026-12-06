import csv
import io
import json
import uuid
from datetime import datetime, time, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

import auth
import models
from database import get_db

router = APIRouter(prefix="/api/assignments", tags=["assignments"])


class QuestionInput(BaseModel):
    prompt: str = Field(min_length=1, max_length=1000)
    options: list[str] = Field(min_length=2, max_length=6)
    correctOption: int = Field(ge=0, le=5)


class AssignmentInput(BaseModel):
    title: str = Field(min_length=1, max_length=160)
    batchId: str
    deadline: str
    questions: list[QuestionInput] = Field(min_length=1, max_length=50)


class AssignmentSubmission(BaseModel):
    answers: dict[str, int]


def _can_view(user: models.User, batch: models.Batch | None) -> bool:
    return user.role == "admin" or (
        user.role == "volunteer" and batch is not None
        and user.assigned_village == batch.village
    )


def _deadline(value: str) -> str:
    try:
        date = datetime.strptime(value, "%Y-%m-%d").date()
    except ValueError as exc:
        raise HTTPException(status_code=422, detail="Deadline must be YYYY-MM-DD") from exc
    india = timezone(timedelta(hours=5, minutes=30), "IST")
    return datetime.combine(date, time(23, 59, 59), tzinfo=india).astimezone(timezone.utc).isoformat()


@router.post("")
def create_assignment(payload: AssignmentInput,
                      user: models.User = Depends(auth.require_authenticated_user),
                      db: Session = Depends(get_db)):
    if user.role not in ("admin", "volunteer"):
        raise HTTPException(status_code=403, detail="Volunteer or admin access required")
    batch = db.query(models.Batch).filter(models.Batch.id == payload.batchId, models.Batch.deleted.is_(False)).first()
    if not batch or not _can_view(user, batch):
        raise HTTPException(status_code=404, detail="Batch not found or not available to this account")
    learners = db.query(models.Learner).filter(
        models.Learner.batch_id == batch.id,
        models.Learner.village == batch.village,
        models.Learner.deleted.is_(False),
    ).order_by(models.Learner.name).all()
    if not learners:
        raise HTTPException(status_code=422, detail="The selected batch has no active learners")
    deadline = _deadline(payload.deadline)
    now = datetime.now(timezone.utc).isoformat()
    group_id = str(uuid.uuid4())
    questions = []
    for item in payload.questions:
        options = [option.strip() for option in item.options]
        if any(not option for option in options) or item.correctOption >= len(options):
            raise HTTPException(status_code=422, detail="Every question needs non-empty options and a valid correct answer")
        questions.append({"id": str(uuid.uuid4()), "prompt": item.prompt.strip(), "options": options, "correctOption": item.correctOption})
    records = [models.LearnerAssignment(
        id=str(uuid.uuid4()), learner_id=learner.id, group_id=group_id, batch_id=batch.id,
        created_by=user.id, title=payload.title.strip(), assigned_at=now, deadline=deadline,
        status="assigned", completed_questions=0, total_questions=len(questions),
        questions_json=json.dumps(questions, ensure_ascii=False), created_at=now, updated_at=now,
    ) for learner in learners]
    db.add_all(records)
    db.commit()
    return {"groupId": group_id, "assignedCount": len(records), "title": payload.title.strip(), "deadline": deadline}


@router.get("")
def list_assignments(user: models.User = Depends(auth.require_authenticated_user), db: Session = Depends(get_db)):
    if user.role not in ("admin", "volunteer"):
        raise HTTPException(status_code=403, detail="Volunteer or admin access required")
    rows = db.query(models.LearnerAssignment).order_by(models.LearnerAssignment.assigned_at.desc()).all()
    grouped = {}
    for row in rows:
        key = row.group_id or row.id
        batch = db.query(models.Batch).filter(models.Batch.id == row.batch_id).first() if row.batch_id else None
        if not _can_view(user, batch):
            continue
        entry = grouped.setdefault(key, {"id": key, "title": row.title, "assignedAt": row.assigned_at,
            "deadline": row.deadline, "batchId": row.batch_id, "batchName": batch.name if batch else "",
            "village": batch.village if batch else "", "recipients": 0, "submitted": 0,
            "totalQuestions": row.total_questions})
        entry["recipients"] += 1
        entry["submitted"] += int(row.status == "completed")
    return {"assignments": list(grouped.values())}


@router.get("/{group_id}/export.csv")
def export_assignment(group_id: str, user: models.User = Depends(auth.require_authenticated_user), db: Session = Depends(get_db)):
    if user.role not in ("admin", "volunteer"):
        raise HTTPException(status_code=403, detail="Volunteer or admin access required")
    rows = db.query(models.LearnerAssignment).filter(
        (models.LearnerAssignment.group_id == group_id) | (models.LearnerAssignment.id == group_id)
    ).order_by(models.LearnerAssignment.learner_id).all()
    scoped = []
    for row in rows:
        batch = db.query(models.Batch).filter(models.Batch.id == row.batch_id).first() if row.batch_id else None
        if _can_view(user, batch):
            learner = db.query(models.Learner).filter(models.Learner.id == row.learner_id).first()
            scoped.append((row, batch, learner))
    if not scoped:
        raise HTTPException(status_code=404, detail="Assignment not found")
    output = io.StringIO(newline="")
    writer = csv.writer(output)
    writer.writerow(["Assignment", "Assigned at", "Deadline", "Learner", "Village", "Batch", "Status", "Score", "Total", "Percentage"])
    for row, batch, learner in scoped:
        score = row.score if row.score is not None else ""
        total = row.total_questions
        percentage = round(score * 100 / total, 1) if score != "" and total else ""
        values = [row.title, row.assigned_at, row.deadline, learner.name if learner else "", batch.village if batch else "", batch.name if batch else "", row.status, score, total if score != "" else "", percentage]
        safe = [("'" + value if isinstance(value, str) and value.startswith(("=", "+", "-", "@")) else value) for value in values]
        writer.writerow(safe)
    output.seek(0)
    return StreamingResponse(iter([output.getvalue()]), media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="assignment-{group_id}.csv"'})


@router.post("/{assignment_id}/submit")
def submit_assignment(assignment_id: str, payload: AssignmentSubmission,
                      user: models.User = Depends(auth.require_authenticated_user), db: Session = Depends(get_db)):
    if user.role != "learner" or not user.learner_id:
        raise HTTPException(status_code=403, detail="Learner access required")
    row = db.query(models.LearnerAssignment).filter(
        models.LearnerAssignment.id == assignment_id,
        models.LearnerAssignment.learner_id == user.learner_id,
    ).first()
    if not row:
        raise HTTPException(status_code=404, detail="Assignment not found")
    if row.status == "completed":
        if json.loads(row.answers_json or "{}") == payload.answers:
            return {"score": row.score, "totalQuestions": row.total_questions, "submittedAt": row.submitted_at}
        raise HTTPException(status_code=409, detail="This assignment has already been submitted")
    if datetime.fromisoformat(row.deadline) < datetime.now(timezone.utc):
        raise HTTPException(status_code=409, detail="The assignment deadline has passed")
    questions = json.loads(row.questions_json or "[]")
    ids = {question["id"] for question in questions}
    if set(payload.answers) != ids or any(not isinstance(value, int) or value < 0 or value >= len(question["options"])
        for question in questions for value in [payload.answers.get(question["id"], -1)]):
        raise HTTPException(status_code=422, detail="Answer every question using one of its options")
    score = sum(payload.answers[item["id"]] == item["correctOption"] for item in questions)
    now = datetime.now(timezone.utc).isoformat()
    row.answers_json = json.dumps(payload.answers)
    row.score = score
    row.submitted_at = now
    row.status = "completed"
    row.completed_questions = row.total_questions
    row.updated_at = now
    db.commit()
    return {"score": score, "totalQuestions": row.total_questions, "submittedAt": now}
