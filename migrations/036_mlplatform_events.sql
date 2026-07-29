-- 036_mlplatform_events.sql
-- ML platform event warehouse + effectively-once registry.
-- Apply as superuser / DB owner after 035. Requires schema mlplatform + role auxel_mlplatform.
-- RFC: docs/adr/001-mlplatform-schema-objects.md

-- Correctness gate: unique event_id across the warehouse (partitioned tables cannot PK on event_id alone).
CREATE TABLE IF NOT EXISTS mlplatform.event_id_registry (
    event_id         TEXT PRIMARY KEY,
    event_timestamp  TIMESTAMPTZ NOT NULL,
    inserted_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_event_id_registry_ts
    ON mlplatform.event_id_registry (event_timestamp DESC);

-- Immutable append-oriented warehouse. PK includes partition key (Postgres requirement).
CREATE TABLE IF NOT EXISTS mlplatform.events_raw (
    event_id              TEXT NOT NULL,
    event_type            VARCHAR(64) NOT NULL,
    entity_type           VARCHAR(64) NOT NULL,
    entity_id             TEXT NOT NULL,
    event_timestamp       TIMESTAMPTZ NOT NULL,
    ingestion_timestamp   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    payload               JSONB NOT NULL,
    metadata              JSONB,
    source_partition      INTEGER,
    source_offset         TEXT,
    dedup_key             VARCHAR(256),
    processed             BOOLEAN NOT NULL DEFAULT FALSE,
    processing_timestamp  TIMESTAMPTZ,
    retry_count           INTEGER NOT NULL DEFAULT 0,
    dead_letter           BOOLEAN NOT NULL DEFAULT FALSE,
    dead_letter_reason    TEXT,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (event_id, event_timestamp)
) PARTITION BY RANGE (event_timestamp);

-- Initial monthly partition (2026-07) + DEFAULT for out-of-range timestamps.
CREATE TABLE IF NOT EXISTS mlplatform.events_raw_2026_07
    PARTITION OF mlplatform.events_raw
    FOR VALUES FROM ('2026-07-01') TO ('2026-08-01');

CREATE TABLE IF NOT EXISTS mlplatform.events_raw_default
    PARTITION OF mlplatform.events_raw DEFAULT;

CREATE INDEX IF NOT EXISTS idx_events_raw_entity
    ON mlplatform.events_raw (entity_type, entity_id, event_timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_events_raw_type
    ON mlplatform.events_raw (event_type, event_timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_events_raw_dedup
    ON mlplatform.events_raw (dedup_key)
    WHERE dedup_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_events_raw_unprocessed
    ON mlplatform.events_raw (processed, dead_letter)
    WHERE NOT processed AND NOT dead_letter;
CREATE INDEX IF NOT EXISTS idx_events_raw_ingestion
    ON mlplatform.events_raw (ingestion_timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_events_raw_payload_gin
    ON mlplatform.events_raw USING GIN (payload jsonb_path_ops);

-- Audit / occurrence counter only — not the ingest correctness mechanism.
CREATE TABLE IF NOT EXISTS mlplatform.event_dedup_log (
    dedup_key         VARCHAR(256) PRIMARY KEY,
    event_id          TEXT NOT NULL,
    first_seen_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_seen_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    occurrence_count  INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS idx_dedup_log_expiry
    ON mlplatform.event_dedup_log (last_seen_at);

ALTER TABLE mlplatform.event_id_registry OWNER TO auxel_mlplatform;
ALTER TABLE mlplatform.events_raw OWNER TO auxel_mlplatform;
ALTER TABLE mlplatform.events_raw_2026_07 OWNER TO auxel_mlplatform;
ALTER TABLE mlplatform.events_raw_default OWNER TO auxel_mlplatform;
ALTER TABLE mlplatform.event_dedup_log OWNER TO auxel_mlplatform;

GRANT SELECT, INSERT, UPDATE, DELETE ON mlplatform.event_id_registry TO auxel_mlplatform;
GRANT SELECT, INSERT, UPDATE, DELETE ON mlplatform.events_raw TO auxel_mlplatform;
GRANT SELECT, INSERT, UPDATE, DELETE ON mlplatform.events_raw_2026_07 TO auxel_mlplatform;
GRANT SELECT, INSERT, UPDATE, DELETE ON mlplatform.events_raw_default TO auxel_mlplatform;
GRANT SELECT, INSERT, UPDATE, DELETE ON mlplatform.event_dedup_log TO auxel_mlplatform;
