CREATE TABLE IF NOT EXISTS assessments (
    id VARCHAR NOT NULL PRIMARY KEY,
    learner_id VARCHAR NOT NULL,
    batch_id VARCHAR NOT NULL,
    assessed_by VARCHAR NOT NULL,
    date VARCHAR NOT NULL,
    letter_score INTEGER NOT NULL,
    word_score INTEGER NOT NULL,
    sentence_score INTEGER NOT NULL,
    writing_score INTEGER NOT NULL,
    numeracy_score INTEGER NOT NULL,
    total_score INTEGER NOT NULL,
    computed_level INTEGER NOT NULL,
    milestone_unlocked VARCHAR,
    notes TEXT,
    created_at VARCHAR NOT NULL,
    updated_at VARCHAR NOT NULL,
    device_id VARCHAR NOT NULL,
    deleted BOOLEAN NOT NULL,
    server_cursor INTEGER
);
CREATE INDEX IF NOT EXISTS ix_assessments_batch_id ON assessments (batch_id);
CREATE INDEX IF NOT EXISTS ix_assessments_learner_id ON assessments (learner_id);
CREATE INDEX IF NOT EXISTS ix_assessments_server_cursor ON assessments (server_cursor);

CREATE TABLE IF NOT EXISTS attendance_events (
    id VARCHAR NOT NULL PRIMARY KEY,
    learner_id VARCHAR NOT NULL,
    batch_id VARCHAR NOT NULL,
    date VARCHAR NOT NULL,
    status VARCHAR NOT NULL,
    marked_by VARCHAR NOT NULL,
    timestamp VARCHAR NOT NULL,
    created_at VARCHAR NOT NULL,
    updated_at VARCHAR NOT NULL,
    device_id VARCHAR NOT NULL,
    deleted BOOLEAN NOT NULL,
    server_cursor INTEGER
);
CREATE INDEX IF NOT EXISTS idx_batch_date ON attendance_events (batch_id, date);
CREATE INDEX IF NOT EXISTS ix_attendance_events_batch_id ON attendance_events (batch_id);
CREATE INDEX IF NOT EXISTS ix_attendance_events_date ON attendance_events (date);
CREATE INDEX IF NOT EXISTS ix_attendance_events_learner_id ON attendance_events (learner_id);
CREATE INDEX IF NOT EXISTS ix_attendance_events_server_cursor ON attendance_events (server_cursor);

CREATE TABLE IF NOT EXISTS batches (
    id VARCHAR NOT NULL PRIMARY KEY,
    name VARCHAR NOT NULL,
    village VARCHAR NOT NULL,
    volunteer_id VARCHAR NOT NULL,
    schedule_description VARCHAR NOT NULL,
    created_at VARCHAR NOT NULL,
    updated_at VARCHAR NOT NULL,
    device_id VARCHAR NOT NULL,
    deleted BOOLEAN NOT NULL,
    field_timestamps TEXT NOT NULL,
    server_cursor INTEGER
);
CREATE INDEX IF NOT EXISTS ix_batches_server_cursor ON batches (server_cursor);

CREATE TABLE IF NOT EXISTS learners (
    id VARCHAR NOT NULL PRIMARY KEY,
    name VARCHAR NOT NULL,
    age INTEGER NOT NULL,
    gender VARCHAR NOT NULL,
    village VARCHAR NOT NULL,
    phone VARCHAR,
    language VARCHAR NOT NULL,
    baseline_level INTEGER NOT NULL,
    current_level INTEGER NOT NULL,
    batch_id VARCHAR NOT NULL,
    created_at VARCHAR NOT NULL,
    updated_at VARCHAR NOT NULL,
    device_id VARCHAR NOT NULL,
    deleted BOOLEAN NOT NULL,
    field_timestamps TEXT NOT NULL,
    server_cursor INTEGER
);
CREATE INDEX IF NOT EXISTS ix_learners_batch_id ON learners (batch_id);
CREATE INDEX IF NOT EXISTS ix_learners_server_cursor ON learners (server_cursor);
CREATE INDEX IF NOT EXISTS ix_learners_village ON learners (village);

CREATE TABLE IF NOT EXISTS outreach_logs (
    id VARCHAR NOT NULL PRIMARY KEY,
    learner_id VARCHAR NOT NULL,
    contact_method VARCHAR NOT NULL,
    reason VARCHAR NOT NULL,
    notes TEXT NOT NULL,
    outcome VARCHAR NOT NULL,
    logged_by VARCHAR NOT NULL,
    created_at VARCHAR NOT NULL,
    updated_at VARCHAR NOT NULL,
    device_id VARCHAR NOT NULL,
    deleted BOOLEAN NOT NULL,
    server_cursor INTEGER
);
CREATE INDEX IF NOT EXISTS ix_outreach_logs_learner_id ON outreach_logs (learner_id);
CREATE INDEX IF NOT EXISTS ix_outreach_logs_server_cursor ON outreach_logs (server_cursor);

CREATE TABLE IF NOT EXISTS processed_sync_operations (
    id VARCHAR NOT NULL PRIMARY KEY,
    user_id VARCHAR NOT NULL,
    entity_type VARCHAR NOT NULL,
    entity_id VARCHAR NOT NULL,
    fingerprint VARCHAR NOT NULL,
    processed_at DATETIME NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_processed_sync_operations_user_id
    ON processed_sync_operations (user_id);

CREATE TABLE IF NOT EXISTS sync_cursor_tracker (
    id INTEGER NOT NULL PRIMARY KEY,
    current_cursor INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
    id VARCHAR NOT NULL PRIMARY KEY,
    email VARCHAR NOT NULL,
    hashed_password VARCHAR NOT NULL,
    full_name VARCHAR NOT NULL,
    role VARCHAR NOT NULL,
    assigned_village VARCHAR,
    created_at DATETIME
);
CREATE UNIQUE INDEX IF NOT EXISTS ix_users_email ON users (email);
CREATE INDEX IF NOT EXISTS ix_users_id ON users (id);
