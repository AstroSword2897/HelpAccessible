-- Parental controls: caregiver PIN-lock (per-caregiver) + screen-time usage counters (per-child/day).

CREATE TABLE IF NOT EXISTS parental_controls (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  pin_hash TEXT,
  pin_lock_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  failed_attempts INTEGER NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0 AND failed_attempts <= 20),
  locked_until TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS parental_controls_user_id_unique ON parental_controls(user_id);

CREATE TABLE IF NOT EXISTS child_screen_time_usage (
  id SERIAL PRIMARY KEY,
  child_id INTEGER NOT NULL REFERENCES child_profiles(id) ON DELETE CASCADE,
  usage_date DATE NOT NULL,
  active_minutes INTEGER NOT NULL DEFAULT 0 CHECK (active_minutes >= 0),
  extra_minutes_granted INTEGER NOT NULL DEFAULT 0 CHECK (extra_minutes_granted >= 0),
  locked_out_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS child_screen_time_usage_child_date_unique
  ON child_screen_time_usage(child_id, usage_date);
CREATE INDEX IF NOT EXISTS idx_child_screen_time_usage_child_id ON child_screen_time_usage(child_id);

ALTER TABLE child_profiles ADD COLUMN IF NOT EXISTS screen_time_settings JSONB DEFAULT '{
  "enabled": false,
  "dailyLimitMinutes": null,
  "windowStart": null,
  "windowEnd": null
}'::jsonb;
