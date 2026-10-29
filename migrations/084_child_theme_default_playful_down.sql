-- Rollback of 084: new children default to Calm again. Existing rows are untouched.
ALTER TABLE child_profiles ALTER COLUMN theme SET DEFAULT 'calm';
