CREATE TABLE IF NOT EXISTS lesson_attempts (
    id VARCHAR PRIMARY KEY,
    learner_id VARCHAR NOT NULL,
    batch_id VARCHAR NOT NULL,
    lesson_id VARCHAR NOT NULL,
    submitted_by VARCHAR NOT NULL,
    attempted_at VARCHAR NOT NULL,
    answers_json TEXT NOT NULL,
    score INTEGER NOT NULL,
    total_questions INTEGER NOT NULL,
    passed BOOLEAN NOT NULL,
    created_at VARCHAR NOT NULL,
    updated_at VARCHAR NOT NULL,
    device_id VARCHAR NOT NULL,
    deleted BOOLEAN NOT NULL DEFAULT FALSE,
    server_cursor INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS ix_lesson_attempts_learner_id
    ON lesson_attempts (learner_id);
CREATE INDEX IF NOT EXISTS ix_lesson_attempts_batch_id
    ON lesson_attempts (batch_id);
CREATE INDEX IF NOT EXISTS ix_lesson_attempts_lesson_id
    ON lesson_attempts (lesson_id);
CREATE INDEX IF NOT EXISTS ix_lesson_attempts_server_cursor
    ON lesson_attempts (server_cursor);
