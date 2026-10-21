from fastapi import FastAPI, Depends, HTTPException, status
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.orm import Session
from datetime import datetime

from database import engine, Base, get_db
import models
import auth
from sync import router as sync_router
from analytics import router as analytics_router
from insights import router as insights_router

# Create all database tables
Base.metadata.create_all(bind=engine)

app = FastAPI(
    title="Adult Literacy Program Tracker API",
    description="Offline-First Sync, Analytics, and AI Insights Backend",
    version="1.0.0"
)

# Enable CORS for frontend Vite dev server and PWA
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Include routers
app.include_router(sync_router)
app.include_router(analytics_router)
app.include_router(insights_router)

@app.get("/api/health")
def health_check():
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
        expires_in=60 * 24 * 7 * 60, # seconds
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
