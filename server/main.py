import os
from contextlib import asynccontextmanager
from fastapi import FastAPI, Depends, HTTPException, status
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text
from sqlalchemy.orm import Session
from datetime import datetime

from database import engine, get_db
from migrate import assert_migrations_current
import models
import auth
from sync import router as sync_router
from analytics import router as analytics_router
from ai_routes import router as ai_router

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
            assignedVillage=user.assigned_village
        )
    )

@app.get("/api/auth/me", response_model=auth.UserResponse)
def get_me(current_user: models.User = Depends(auth.require_authenticated_user)):
    return auth.UserResponse(
        id=current_user.id,
        email=current_user.email,
        fullName=current_user.full_name,
        role=current_user.role,
        assignedVillage=current_user.assigned_village
    )

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="127.0.0.1", port=8000, reload=True)
