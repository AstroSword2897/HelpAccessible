CREATE TABLE IF NOT EXISTS learner_profile (
  child_id INTEGER PRIMARY KEY REFERENCES child_profiles(id) ON DELETE CASCADE,
  reinforcer_categories JSONB NOT NULL DEFAULT '[]'::jsonb,
  regulation_strategies JSONB NOT NULL DEFAULT '[]'::jsonb,
  known_difficulty_contexts JSONB NOT NULL DEFAULT '[]'::jsonb,
  available_settings JSONB NOT NULL DEFAULT '[]'::jsonb,
  high_aversion_triggers JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
