-- Owner decision 2026-10-28: a new child starts on the Playful tablet theme (was Calm).
-- Changes only the default for new rows; every existing child keeps the theme it has.
ALTER TABLE child_profiles ALTER COLUMN theme SET DEFAULT 'playful';
