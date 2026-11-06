CREATE TABLE IF NOT EXISTS ai_consent_events (
    id VARCHAR PRIMARY KEY,
    learner_id VARCHAR NOT NULL,
    purpose VARCHAR NOT NULL,
    action VARCHAR NOT NULL,
    consent_version VARCHAR NOT NULL,
    consented_by VARCHAR NOT NULL,
    recorded_at VARCHAR NOT NULL,
    created_at VARCHAR NOT NULL,
    updated_at VARCHAR NOT NULL,
    device_id VARCHAR NOT NULL,
    deleted BOOLEAN NOT NULL DEFAULT FALSE,
    server_cursor INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS ix_ai_consent_events_learner_id
    ON ai_consent_events (learner_id);
CREATE INDEX IF NOT EXISTS ix_ai_consent_events_consented_by
    ON ai_consent_events (consented_by);
CREATE INDEX IF NOT EXISTS ix_ai_consent_events_server_cursor
    ON ai_consent_events (server_cursor);
