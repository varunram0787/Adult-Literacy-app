from datetime import datetime
from sqlalchemy import (
    Column,
    String,
    Integer,
    Boolean,
    DateTime,
    Text,
    Index
)
from database import Base

class User(Base):
    __tablename__ = "users"

    id = Column(String, primary_key=True, index=True)
    email = Column(String, unique=True, index=True, nullable=False)
    hashed_password = Column(String, nullable=False)
    full_name = Column(String, nullable=False)
    role = Column(String, default="volunteer", nullable=False) # 'volunteer' | 'admin' | 'learner'
    assigned_village = Column(String, nullable=True)
    learner_id = Column(String, nullable=True, unique=True, index=True)
    created_at = Column(DateTime, default=datetime.utcnow)

class SyncCursorTracker(Base):
    __tablename__ = "sync_cursor_tracker"

    id = Column(Integer, primary_key=True, autoincrement=True)
    current_cursor = Column(Integer, default=0, nullable=False)

class ProcessedSyncOperation(Base):
    __tablename__ = "processed_sync_operations"

    id = Column(String, primary_key=True)
    user_id = Column(String, nullable=False, index=True)
    entity_type = Column(String, nullable=False)
    entity_id = Column(String, nullable=False)
    fingerprint = Column(String, nullable=False)
    processed_at = Column(DateTime, default=datetime.utcnow, nullable=False)

class Learner(Base):
    __tablename__ = "learners"

    id = Column(String, primary_key=True) # UUID v4
    name = Column(String, nullable=False)
    age = Column(Integer, nullable=False)
    gender = Column(String, nullable=False)
    village = Column(String, nullable=False, index=True)
    phone = Column(String, nullable=True)
    language = Column(String, default="kn", nullable=False)
    baseline_level = Column(Integer, default=0, nullable=False)
    current_level = Column(Integer, default=0, nullable=False)
    batch_id = Column(String, nullable=False, index=True)
    created_at = Column(String, nullable=False)
    updated_at = Column(String, nullable=False)
    device_id = Column(String, nullable=False)
    deleted = Column(Boolean, default=False, nullable=False)
    field_timestamps = Column(Text, default="{}", nullable=False) # JSON map of { field: iso_str }
    server_cursor = Column(Integer, default=0, index=True)

class Batch(Base):
    __tablename__ = "batches"

    id = Column(String, primary_key=True) # UUID v4
    name = Column(String, nullable=False)
    village = Column(String, nullable=False)
    volunteer_id = Column(String, nullable=False)
    schedule_description = Column(String, default="", nullable=False)
    schedule_days = Column(Text, default="[]", nullable=False)
    start_time = Column(String, nullable=True)
    end_time = Column(String, nullable=True)
    created_at = Column(String, nullable=False)
    updated_at = Column(String, nullable=False)
    device_id = Column(String, nullable=False)
    deleted = Column(Boolean, default=False, nullable=False)
    field_timestamps = Column(Text, default="{}", nullable=False)
    server_cursor = Column(Integer, default=0, index=True)

class LearnerAssignment(Base):
    __tablename__ = "learner_assignments"

    id = Column(String, primary_key=True)
    learner_id = Column(String, nullable=False, index=True)
    group_id = Column(String, nullable=True, index=True)
    batch_id = Column(String, nullable=True, index=True)
    created_by = Column(String, nullable=True)
    title = Column(String, nullable=False)
    assigned_at = Column(String, nullable=False)
    deadline = Column(String, nullable=False)
    status = Column(String, nullable=False, default="assigned")
    completed_questions = Column(Integer, nullable=False, default=0)
    total_questions = Column(Integer, nullable=False)
    questions_json = Column(Text, nullable=False, default="[]")
    answers_json = Column(Text, nullable=True)
    score = Column(Integer, nullable=True)
    submitted_at = Column(String, nullable=True)
    created_at = Column(String, nullable=False)
    updated_at = Column(String, nullable=False)

class AttendanceEvent(Base):
    __tablename__ = "attendance_events"

    id = Column(String, primary_key=True) # UUID v4 (Append-only event)
    learner_id = Column(String, nullable=False, index=True)
    batch_id = Column(String, nullable=False, index=True)
    date = Column(String, nullable=False, index=True) # YYYY-MM-DD
    status = Column(String, nullable=False) # 'present' | 'absent'
    marked_by = Column(String, nullable=False)
    timestamp = Column(String, nullable=False) # ISO
    created_at = Column(String, nullable=False)
    updated_at = Column(String, nullable=False)
    device_id = Column(String, nullable=False)
    deleted = Column(Boolean, default=False, nullable=False)
    server_cursor = Column(Integer, default=0, index=True)

    __table_args__ = (
        Index("idx_batch_date", "batch_id", "date"),
    )

class Assessment(Base):
    __tablename__ = "assessments"

    id = Column(String, primary_key=True) # UUID v4 (Append-only)
    learner_id = Column(String, nullable=False, index=True)
    batch_id = Column(String, nullable=False, index=True)
    assessed_by = Column(String, nullable=False)
    date = Column(String, nullable=False)
    letter_score = Column(Integer, default=0, nullable=False)
    word_score = Column(Integer, default=0, nullable=False)
    sentence_score = Column(Integer, default=0, nullable=False)
    writing_score = Column(Integer, default=0, nullable=False)
    numeracy_score = Column(Integer, default=0, nullable=False)
    total_score = Column(Integer, default=0, nullable=False)
    computed_level = Column(Integer, default=0, nullable=False)
    milestone_unlocked = Column(String, nullable=True)
    notes = Column(Text, nullable=True)
    created_at = Column(String, nullable=False)
    updated_at = Column(String, nullable=False)
    device_id = Column(String, nullable=False)
    deleted = Column(Boolean, default=False, nullable=False)
    server_cursor = Column(Integer, default=0, index=True)

class LessonAttempt(Base):
    __tablename__ = "lesson_attempts"

    id = Column(String, primary_key=True)
    learner_id = Column(String, nullable=False, index=True)
    batch_id = Column(String, nullable=False, index=True)
    lesson_id = Column(String, nullable=False, index=True)
    submitted_by = Column(String, nullable=False)
    attempted_at = Column(String, nullable=False)
    answers_json = Column(Text, nullable=False)
    score = Column(Integer, nullable=False)
    total_questions = Column(Integer, nullable=False)
    passed = Column(Boolean, nullable=False)
    created_at = Column(String, nullable=False)
    updated_at = Column(String, nullable=False)
    device_id = Column(String, nullable=False)
    deleted = Column(Boolean, default=False, nullable=False)
    server_cursor = Column(Integer, default=0, index=True)

class AIConsentEvent(Base):
    __tablename__ = "ai_consent_events"

    id = Column(String, primary_key=True)
    learner_id = Column(String, nullable=False, index=True)
    purpose = Column(String, nullable=False)
    action = Column(String, nullable=False)
    consent_version = Column(String, nullable=False)
    consented_by = Column(String, nullable=False, index=True)
    recorded_at = Column(String, nullable=False)
    created_at = Column(String, nullable=False)
    updated_at = Column(String, nullable=False)
    device_id = Column(String, nullable=False)
    deleted = Column(Boolean, default=False, nullable=False)
    server_cursor = Column(Integer, default=0, index=True)

class OutreachLog(Base):
    __tablename__ = "outreach_logs"

    id = Column(String, primary_key=True) # UUID v4
    learner_id = Column(String, nullable=False, index=True)
    contact_method = Column(String, nullable=False) # 'call' | 'whatsapp' | 'home_visit'
    reason = Column(String, nullable=False)
    notes = Column(Text, nullable=False)
    outcome = Column(String, nullable=False) # 'resolved' | 'pending' | 'escalated'
    logged_by = Column(String, nullable=False)
    created_at = Column(String, nullable=False)
    updated_at = Column(String, nullable=False)
    device_id = Column(String, nullable=False)
    deleted = Column(Boolean, default=False, nullable=False)
    server_cursor = Column(Integer, default=0, index=True)
