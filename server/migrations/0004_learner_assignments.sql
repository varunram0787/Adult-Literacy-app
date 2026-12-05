CREATE TABLE IF NOT EXISTS learner_assignments (
    id VARCHAR NOT NULL PRIMARY KEY,
    learner_id VARCHAR NOT NULL,
    title VARCHAR NOT NULL,
    assigned_at VARCHAR NOT NULL,
    deadline VARCHAR NOT NULL,
    status VARCHAR NOT NULL DEFAULT 'assigned',
    completed_questions INTEGER NOT NULL DEFAULT 0,
    total_questions INTEGER NOT NULL,
    created_at VARCHAR NOT NULL,
    updated_at VARCHAR NOT NULL
);

CREATE INDEX IF NOT EXISTS ix_learner_assignments_learner_id
    ON learner_assignments (learner_id);
