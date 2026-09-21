-- Caregiver-authoritative Playtime configuration (AU-PLAY-02). One row per child.

CREATE TABLE IF NOT EXISTS playtime_settings (
  id SERIAL PRIMARY KEY,
  child_id INTEGER NOT NULL REFERENCES child_profiles(id) ON DELETE CASCADE,
  allowed_world_ids JSONB NOT NULL,
  allowed_domain_ids JSONB NOT NULL,
  session_duration_minutes INTEGER,
  sensory_intensity TEXT NOT NULL DEFAULT 'standard'
    CHECK (sensory_intensity IN ('calm','standard','high')),
  reduced_motion BOOLEAN NOT NULL DEFAULT FALSE,
  sound_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  allowed_communication_modalities JSONB NOT NULL,
  required_subdomain_ids JSONB NOT NULL DEFAULT '[]',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS playtime_settings_child_id_unique ON playtime_settings(child_id);
