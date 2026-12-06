ALTER TABLE learner_assignments ADD COLUMN group_id VARCHAR;
ALTER TABLE learner_assignments ADD COLUMN batch_id VARCHAR;
ALTER TABLE learner_assignments ADD COLUMN created_by VARCHAR;
ALTER TABLE learner_assignments ADD COLUMN questions_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE learner_assignments ADD COLUMN answers_json TEXT;
ALTER TABLE learner_assignments ADD COLUMN score INTEGER;
ALTER TABLE learner_assignments ADD COLUMN submitted_at VARCHAR;
CREATE INDEX IF NOT EXISTS ix_learner_assignments_group_id ON learner_assignments (group_id);
CREATE INDEX IF NOT EXISTS ix_learner_assignments_batch_id ON learner_assignments (batch_id);
