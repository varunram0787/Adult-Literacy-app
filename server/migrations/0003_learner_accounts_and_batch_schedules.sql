ALTER TABLE users ADD COLUMN learner_id VARCHAR;
CREATE UNIQUE INDEX IF NOT EXISTS ix_users_learner_id ON users (learner_id);

ALTER TABLE batches ADD COLUMN schedule_days TEXT NOT NULL DEFAULT '[]';
ALTER TABLE batches ADD COLUMN start_time VARCHAR;
ALTER TABLE batches ADD COLUMN end_time VARCHAR;

UPDATE batches
SET schedule_days = '[1,2,3,4,5]', start_time = '09:00', end_time = '10:30'
WHERE schedule_description = 'Mon - Fri 9:00 AM - 10:30 AM';
UPDATE batches
SET schedule_days = '[1,2,3,4,5,6]', start_time = '11:00', end_time = '12:30'
WHERE schedule_description = 'Mon - Sat 11:00 AM - 12:30 PM';
UPDATE batches
SET schedule_days = '[2,3,4,5,6]', start_time = '17:30', end_time = '19:00'
WHERE schedule_description = 'Tue - Sat 5:30 PM - 7:00 PM';
