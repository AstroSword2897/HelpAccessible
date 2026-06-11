ALTER TABLE behavior_events
  ADD COLUMN IF NOT EXISTS analysis_period TEXT NOT NULL DEFAULT 'intervention';
