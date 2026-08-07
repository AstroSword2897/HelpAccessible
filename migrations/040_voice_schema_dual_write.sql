-- 040_voice_schema_dual_write.sql
-- Shadow voice-owned data for the dual-write transition described by ADR 003.
-- Apply as DB owner after 035. Public remains the read source during soak.

CREATE TABLE IF NOT EXISTS voice.enrollments (
  child_id                 INTEGER PRIMARY KEY,
  caregiver_consent_at     TIMESTAMPTZ,
  enrollment_status        TEXT NOT NULL DEFAULT 'none'
    CONSTRAINT voice_enrollments_status_check
      CHECK (enrollment_status IN ('none', 'uploaded')),
  reference_audio_url      TEXT,
  reference_object_key     TEXT,
  tts_mode                  TEXT NOT NULL DEFAULT 'browser'
    CONSTRAINT voice_enrollments_tts_mode_check
      CHECK (tts_mode IN ('off', 'browser', 'server')),
  enrollment_id            TEXT,
  enrollment_clip_count     INTEGER
    CONSTRAINT voice_enrollments_clip_count_check
      CHECK (enrollment_clip_count IS NULL OR enrollment_clip_count BETWEEN 1 AND 12),
  default_tone              TEXT
    CONSTRAINT voice_enrollments_default_tone_check CHECK (
      default_tone IS NULL OR default_tone IN (
        'neutral', 'happy', 'calm', 'serious', 'excited', 'whisper', 'warm', 'playful'
      )
    ),
  created_at                TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at                TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT voice_enrollments_object_key_check CHECK (
    reference_object_key IS NULL
    OR reference_object_key LIKE 'voice/voice-samples/%'
  )
);

CREATE INDEX IF NOT EXISTS voice_enrollments_enrollment_id_idx
  ON voice.enrollments (enrollment_id)
  WHERE enrollment_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS voice_enrollments_status_idx
  ON voice.enrollments (enrollment_status);

CREATE TABLE IF NOT EXISTS voice.voice_usage_events (
  id              SERIAL PRIMARY KEY,
  child_id        INTEGER NOT NULL,
  privacy_class   TEXT NOT NULL DEFAULT 'behavioral'
    CONSTRAINT voice_usage_events_privacy_check
      CHECK (privacy_class = 'behavioral'),
  event_type      TEXT NOT NULL,
  provider        TEXT NOT NULL DEFAULT 'unknown',
  ui_action_id    TEXT,
  latency_ms      INTEGER,
  failure_code    TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT voice_usage_events_ui_action_id_length_check
    CHECK (ui_action_id IS NULL OR char_length(ui_action_id) <= 64),
  CONSTRAINT voice_usage_events_failure_code_length_check
    CHECK (failure_code IS NULL OR char_length(failure_code) <= 64),
  CONSTRAINT voice_usage_events_latency_check
    CHECK (latency_ms IS NULL OR latency_ms >= 0)
);

CREATE INDEX IF NOT EXISTS voice_usage_events_child_id_idx
  ON voice.voice_usage_events (child_id);
CREATE INDEX IF NOT EXISTS voice_usage_events_created_at_idx
  ON voice.voice_usage_events (created_at);
CREATE INDEX IF NOT EXISTS voice_usage_events_event_type_idx
  ON voice.voice_usage_events (event_type);

CREATE TABLE IF NOT EXISTS voice.voice_system_events (
  id              SERIAL PRIMARY KEY,
  privacy_class   TEXT NOT NULL DEFAULT 'system'
    CONSTRAINT voice_system_events_privacy_check
      CHECK (privacy_class = 'system'),
  component       TEXT NOT NULL,
  event_type      TEXT NOT NULL,
  provider        TEXT NOT NULL DEFAULT 'unknown',
  latency_ms      INTEGER,
  status_code     INTEGER,
  failure_code    TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT voice_system_events_failure_code_length_check
    CHECK (failure_code IS NULL OR char_length(failure_code) <= 64),
  CONSTRAINT voice_system_events_latency_check
    CHECK (latency_ms IS NULL OR latency_ms >= 0),
  CONSTRAINT voice_system_events_status_code_check
    CHECK (status_code IS NULL OR status_code BETWEEN 100 AND 599)
);

CREATE INDEX IF NOT EXISTS voice_system_events_created_at_idx
  ON voice.voice_system_events (created_at);
CREATE INDEX IF NOT EXISTS voice_system_events_event_type_idx
  ON voice.voice_system_events (event_type);
CREATE INDEX IF NOT EXISTS voice_system_events_component_idx
  ON voice.voice_system_events (component);

CREATE TABLE IF NOT EXISTS voice.pronunciation_overrides (
  id          SERIAL PRIMARY KEY,
  child_id    INTEGER,
  term        TEXT NOT NULL,
  spoken      TEXT NOT NULL,
  category    TEXT NOT NULL DEFAULT 'general'
    CONSTRAINT voice_pronunciation_category_check
      CHECK (category IN ('medical', 'aac', 'medication', 'name', 'location', 'general')),
  verified    BOOLEAN NOT NULL DEFAULT FALSE,
  source      TEXT NOT NULL DEFAULT 'caregiver'
    CONSTRAINT voice_pronunciation_source_check
      CHECK (source IN ('seed', 'caregiver', 'g2p_cache')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS voice_pronunciation_global_term_uidx
  ON voice.pronunciation_overrides (lower(term))
  WHERE child_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS voice_pronunciation_child_term_uidx
  ON voice.pronunciation_overrides (child_id, lower(term))
  WHERE child_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS voice_pronunciation_child_id_idx
  ON voice.pronunciation_overrides (child_id);
CREATE INDEX IF NOT EXISTS voice_pronunciation_category_idx
  ON voice.pronunciation_overrides (category);

ALTER TABLE voice.enrollments OWNER TO auxel_voice;
ALTER TABLE voice.voice_usage_events OWNER TO auxel_voice;
ALTER TABLE voice.voice_system_events OWNER TO auxel_voice;
ALTER TABLE voice.pronunciation_overrides OWNER TO auxel_voice;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA voice TO auxel_voice;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA voice TO auxel_voice;

-- Temporary monolith permissions authorized by
-- docs/adr/003-voice-schema-dual-write.md. Remove these grants after voice-api
-- becomes the sole writer.
DO $$
DECLARE
  app_role name;
BEGIN
  SELECT tableowner INTO app_role
  FROM pg_tables
  WHERE schemaname = 'public' AND tablename = 'child_profiles';

  IF app_role IS NULL THEN
    RAISE NOTICE '040: public.child_profiles not found - skipping app grants';
    RETURN;
  END IF;

  EXECUTE format('GRANT USAGE ON SCHEMA voice TO %I', app_role);
  EXECUTE format(
    'GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA voice TO %I',
    app_role
  );
  EXECUTE format(
    'GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA voice TO %I',
    app_role
  );
END $$;

-- Repeatable backfill plus delta under a migration-specific advisory lock.
CREATE OR REPLACE FUNCTION pg_temp.voice_try_timestamptz(raw_value TEXT)
RETURNS TIMESTAMPTZ
LANGUAGE plpgsql
IMMUTABLE
AS $$
BEGIN
  RETURN raw_value::TIMESTAMPTZ;
EXCEPTION WHEN OTHERS THEN
  RETURN NULL;
END;
$$;

DO $$
BEGIN
  -- Transaction-scoped locking cannot remain attached to a pooled connection
  -- if the migration fails partway through.
  PERFORM pg_advisory_xact_lock(872014040);

  INSERT INTO voice.voice_usage_events (
    id, child_id, privacy_class, event_type, provider, ui_action_id,
    latency_ms, failure_code, created_at
  )
  SELECT
    id, child_id, privacy_class, event_type, provider, ui_action_id,
    latency_ms, failure_code, created_at
  FROM public.voice_usage_events
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO voice.voice_system_events (
    id, privacy_class, component, event_type, provider, latency_ms,
    status_code, failure_code, created_at
  )
  SELECT
    id, privacy_class, component, event_type, provider, latency_ms,
    status_code, failure_code, created_at
  FROM public.voice_system_events
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO voice.pronunciation_overrides (
    id, child_id, term, spoken, category, verified, source, created_at, updated_at
  )
  SELECT
    id, child_id, term, spoken, category, verified, source, created_at, updated_at
  FROM public.pronunciation_overrides
  ON CONFLICT (id) DO UPDATE SET
    child_id = EXCLUDED.child_id,
    term = EXCLUDED.term,
    spoken = EXCLUDED.spoken,
    category = EXCLUDED.category,
    verified = EXCLUDED.verified,
    source = EXCLUDED.source,
    created_at = EXCLUDED.created_at,
    updated_at = EXCLUDED.updated_at;

  INSERT INTO voice.enrollments (
    child_id,
    caregiver_consent_at,
    enrollment_status,
    reference_audio_url,
    tts_mode,
    enrollment_id,
    enrollment_clip_count,
    default_tone,
    updated_at
  )
  SELECT
    id,
    CASE
      WHEN voice_data->>'caregiverConsentAt' IS NULL THEN NULL
      ELSE pg_temp.voice_try_timestamptz(voice_data->>'caregiverConsentAt')
    END,
    CASE
      WHEN voice_data->>'enrollmentStatus' = 'uploaded' THEN 'uploaded'
      ELSE 'none'
    END,
    NULLIF(voice_data->>'referenceAudioUrl', ''),
    CASE
      WHEN voice_data->>'ttsMode' IN ('off', 'browser', 'server')
        THEN voice_data->>'ttsMode'
      ELSE 'browser'
    END,
    NULLIF(voice_data->>'enrollmentId', ''),
    CASE
      WHEN voice_data->>'enrollmentClipCount' ~ '^[1-9][0-9]*$'
        THEN LEAST((voice_data->>'enrollmentClipCount')::integer, 12)
      ELSE NULL
    END,
    CASE
      WHEN voice_data->>'defaultTone' IN (
        'neutral', 'happy', 'calm', 'serious', 'excited', 'whisper', 'warm', 'playful'
      ) THEN voice_data->>'defaultTone'
      ELSE NULL
    END,
    NOW()
  FROM (
    SELECT id, communication_board->'voice' AS voice_data
    FROM public.child_profiles
    WHERE jsonb_typeof(communication_board->'voice') = 'object'
  ) profiles
  ON CONFLICT (child_id) DO UPDATE SET
    caregiver_consent_at = EXCLUDED.caregiver_consent_at,
    enrollment_status = EXCLUDED.enrollment_status,
    reference_audio_url = EXCLUDED.reference_audio_url,
    tts_mode = EXCLUDED.tts_mode,
    enrollment_id = EXCLUDED.enrollment_id,
    enrollment_clip_count = EXCLUDED.enrollment_clip_count,
    default_tone = EXCLUDED.default_tone,
    updated_at = NOW();

  PERFORM setval(
    pg_get_serial_sequence('voice.voice_usage_events', 'id'),
    GREATEST(COALESCE((SELECT MAX(id) FROM voice.voice_usage_events), 1), 1),
    true
  );
  PERFORM setval(
    pg_get_serial_sequence('voice.voice_system_events', 'id'),
    GREATEST(COALESCE((SELECT MAX(id) FROM voice.voice_system_events), 1), 1),
    true
  );
  PERFORM setval(
    pg_get_serial_sequence('voice.pronunciation_overrides', 'id'),
    GREATEST(COALESCE((SELECT MAX(id) FROM voice.pronunciation_overrides), 1), 1),
    true
  );
END $$;

COMMENT ON TABLE voice.enrollments IS
  'Voice-owned enrollment metadata; child_id is a soft reference during extraction.';
COMMENT ON COLUMN voice.enrollments.reference_object_key IS
  'Canonical namespaced object key; populated by object dual-write/backfill.';
COMMENT ON TABLE voice.voice_usage_events IS
  'Privacy-safe child-scoped voice telemetry; contains no raw text or audio.';
COMMENT ON TABLE voice.voice_system_events IS
  'Non-identity operational telemetry for voice components.';
