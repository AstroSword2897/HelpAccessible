ALTER TABLE behavior_events
  ADD COLUMN IF NOT EXISTS setting_familiarity TEXT NOT NULL DEFAULT 'known',
  ADD COLUMN IF NOT EXISTS person_familiarity TEXT NOT NULL DEFAULT 'known';
