import os
import json
import secrets
import uuid
from contextlib import asynccontextmanager
from fastapi import FastAPI, Depends, HTTPException, status
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text
from sqlalchemy.orm import Session
from datetime import datetime, time, timedelta, timezone

from database import engine, get_db
from migrate import assert_migrations_current
import models
import auth
from sync import router as sync_router
from analytics import router as analytics_router
from ai_routes import router as ai_router
from assignments import router as assignments_router

environment = os.environ.get("APP_ENV", "development").lower()


@asynccontextmanager
async def lifespan(_: FastAPI):
    assert_migrations_current(engine)
    yield


app = FastAPI(
    title="Adult Literacy Program Tracker API",
    description=(
        "Offline-first sync, analytics, learning progress, and consent-gated AI assistance"
    ),
    version="1.0.0",
    docs_url="/api/docs" if environment == "production" else "/docs",
    openapi_url="/api/openapi.json" if environment == "production" else "/openapi.json",
    redoc_url=None,
    lifespan=lifespan,
)

allowed_origins = [
    origin.strip()
    for origin in os.environ.get(
        "FRONTEND_ORIGINS",
        "http://localhost:5173,http://127.0.0.1:5173"
    ).split(",")
    if origin.strip()
]
if environment == "production" and not os.environ.get("FRONTEND_ORIGINS"):
    raise RuntimeError("FRONTEND_ORIGINS must be configured for production")
if not allowed_origins:
    raise RuntimeError("FRONTEND_ORIGINS must contain at least one allowed origin")
if "*" in allowed_origins:
    raise RuntimeError("FRONTEND_ORIGINS must not contain a wildcard origin")
if environment == "production" and any(
    not origin.startswith("https://") for origin in allowed_origins
):
    raise RuntimeError("Production FRONTEND_ORIGINS must use HTTPS")

# Enable CORS only for explicitly configured frontend origins.
app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
)

@app.middleware("http")
async def disable_api_response_caching(request, call_next):
    response = await call_next(request)
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    return response

# Include routers
app.include_router(sync_router)
app.include_router(analytics_router)
app.include_router(ai_router)
app.include_router(assignments_router)

@app.get("/api/health")
def health_check():
    try:
        with engine.connect() as connection:
            connection.execute(text("SELECT 1"))
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Database health check failed"
        ) from exc
    return {
        "status": "healthy",
        "service": "literacy-tracker-server",
        "timestamp": datetime.utcnow().isoformat()
    }

@app.post("/api/auth/login", response_model=auth.TokenResponse)
def login(req: auth.LoginRequest, db: Session = Depends(get_db)):
    email_clean = req.username.lower().strip()
    user = db.query(models.User).filter(models.User.email == email_clean).first()

    if not user or not auth.verify_password(req.password, user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
            headers={"WWW-Authenticate": "Bearer"}
        )

    token = auth.create_access_token(data={"sub": user.id, "role": user.role})
    return auth.TokenResponse(
        access_token=token,
        token_type="bearer",
        expires_in=auth.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        user=auth.UserResponse(
            id=user.id,
            email=user.email,
            fullName=user.full_name,
            role=user.role,
            assignedVillage=user.assigned_village,
            learnerId=user.learner_id,
        )
    )

@app.get("/api/auth/me", response_model=auth.UserResponse)
def get_me(current_user: models.User = Depends(auth.require_authenticated_user)):
    return auth.UserResponse(
        id=current_user.id,
        email=current_user.email,
        fullName=current_user.full_name,
        role=current_user.role,
        assignedVillage=current_user.assigned_village,
        learnerId=current_user.learner_id,
    )


@app.post("/api/auth/demo-learner", response_model=auth.TokenResponse)
def demo_learner_login(db: Session = Depends(get_db)):
    if environment != "development":
        raise HTTPException(status_code=404, detail="Not found")
    learner = db.query(models.Learner).join(
        models.Batch, models.Batch.id == models.Learner.batch_id
    ).filter(
        models.Learner.deleted.is_(False),
        models.Batch.deleted.is_(False),
    ).order_by(models.Learner.id).first()
    if not learner:
        raise HTTPException(status_code=404, detail="No demo learner is available")
    user = db.query(models.User).filter(
        models.User.learner_id == learner.id,
        models.User.role == "learner",
    ).first()
    if not user:
        user = models.User(
            id=f"demo-learner-{learner.id}",
            email=f"demo+{learner.id}@literacy.local",
            hashed_password=auth.hash_password(secrets.token_urlsafe(32)),
            full_name=learner.name,
            role="learner",
            assigned_village=None,
            learner_id=learner.id,
        )
        db.add(user)
        db.commit()
        db.refresh(user)
    if user.id.startswith("demo-learner-") and not db.query(models.LearnerAssignment).filter(
        models.LearnerAssignment.learner_id == learner.id
    ).first():
        now = datetime.now(timezone.utc)
        db.add(models.LearnerAssignment(
            id=str(uuid.uuid4()),
            learner_id=learner.id,
            title="Everyday words practice (Demo)",
            assigned_at=(now - timedelta(days=2)).isoformat(),
            deadline=(now + timedelta(days=5)).isoformat(),
            status="in_progress",
            completed_questions=2,
            total_questions=5,
            created_at=now.isoformat(),
            updated_at=now.isoformat(),
        ))
        db.commit()
    token = auth.create_access_token(data={"sub": user.id, "role": user.role})
    return auth.TokenResponse(
        access_token=token,
        expires_in=auth.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        user=auth.UserResponse(
            id=user.id,
            email=user.email,
            fullName=user.full_name,
            role=user.role,
            assignedVillage=user.assigned_village,
            learnerId=user.learner_id,
        ),
    )


@app.get("/api/learner/home")
def learner_home(
    current_user: models.User = Depends(auth.require_authenticated_user),
    db: Session = Depends(get_db),
):
    if current_user.role != "learner" or not current_user.learner_id:
        raise HTTPException(status_code=403, detail="Learner access required")
    learner = db.query(models.Learner).filter(
        models.Learner.id == current_user.learner_id,
        models.Learner.deleted.is_(False),
    ).first()
    if not learner:
        raise HTTPException(status_code=404, detail="Learner profile not found")
    batch = db.query(models.Batch).filter(
        models.Batch.id == learner.batch_id,
        models.Batch.deleted.is_(False),
    ).first()
    if not batch:
        raise HTTPException(status_code=404, detail="Learner batch not found")

    assignments = db.query(models.LearnerAssignment).filter(
        models.LearnerAssignment.learner_id == learner.id
    ).order_by(models.LearnerAssignment.deadline.asc()).all()

    try:
        days = set(json.loads(batch.schedule_days or "[]"))
    except (TypeError, ValueError):
        days = set()
    sessions = []
    if days and batch.start_time and batch.end_time:
        india_timezone = timezone(timedelta(hours=5, minutes=30), "IST")
        india_now = datetime.now(india_timezone)
        today = india_now.date()
        for offset in range(31):
            date = today + timedelta(days=offset)
            if date.isoweekday() in days:
                session_start = datetime.combine(
                    date, time.fromisoformat(batch.start_time), tzinfo=india_now.tzinfo
                )
                if session_start <= india_now:
                    continue
                sessions.append({
                    "date": date.isoformat(),
                    "startTime": batch.start_time,
                    "endTime": batch.end_time,
                })
                if len(sessions) == 5:
                    break
    return {
        "learner": {
            "id": learner.id,
            "name": learner.name,
            "currentLevel": learner.current_level,
            "village": learner.village,
        },
        "batch": {
            "id": batch.id,
            "name": batch.name,
            "scheduleDescription": batch.schedule_description,
        },
        "upcomingSessions": sessions,
        "assignments": [{
            "id": assignment.id,
            "title": assignment.title,
            "assignedAt": assignment.assigned_at,
            "deadline": assignment.deadline,
            "status": assignment.status,
            "completedQuestions": assignment.completed_questions,
            "totalQuestions": assignment.total_questions,
            "score": assignment.score,
            "questions": [{"id": question["id"], "prompt": question["prompt"], "options": question["options"]}
                for question in json.loads(assignment.questions_json or "[]")],
        } for assignment in assignments],
        "serverTime": datetime.now(timezone.utc).isoformat(),
    }

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="127.0.0.1", port=8000, reload=True)
