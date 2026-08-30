-- 052_aac_schema_tables.sql
-- AAC catalog + partitioned tablet_events. Apply after 035.
-- RFC: docs/adr/008-aac-schema-dual-write.md
-- Retention: 13 months. Drop partitions older than 13 months (v1 = drop, no archive).
-- Soft-delete catalog via deleted_at; do not hard-delete tiles/boards.

CREATE TABLE IF NOT EXISTS aac.boards (
  id              TEXT PRIMARY KEY,
  title           TEXT NOT NULL,
  frequency_tier  TEXT NOT NULL CHECK (frequency_tier IN ('daily', 'sometimes', 'rare')),
  owning_module   TEXT NOT NULL,
  layout          TEXT NOT NULL,
  catalog_version TEXT NOT NULL,
  deleted_at      TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS aac.tiles (
  tile_id         TEXT NOT NULL,
  board_id        TEXT NOT NULL REFERENCES aac.boards(id),
  page            INTEGER NOT NULL DEFAULT 0,
  label           TEXT NOT NULL,
  speak           TEXT NOT NULL,
  kind            TEXT NOT NULL,
  catalog_version TEXT NOT NULL,
  deleted_at      TIMESTAMPTZ,
  PRIMARY KEY (board_id, tile_id, page)
);

CREATE TABLE IF NOT EXISTS aac.phrases (
  id              SERIAL PRIMARY KEY,
  board_id        TEXT NOT NULL REFERENCES aac.boards(id),
  speak           TEXT NOT NULL,
  catalog_version TEXT NOT NULL,
  deleted_at      TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS aac.child_board_settings (
  child_id        INTEGER NOT NULL,
  enabled_board_ids TEXT[] NOT NULL DEFAULT '{}',
  active_board_id TEXT,
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (child_id)
);

CREATE TABLE IF NOT EXISTS aac.tablet_events (
  id              BIGSERIAL,
  child_id        INTEGER NOT NULL,
  client_event_id TEXT NOT NULL,
  event_type      TEXT NOT NULL,
  payload         JSONB NOT NULL,
  occurred_at     TIMESTAMPTZ NOT NULL,
  received_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  catalog_version TEXT,
  PRIMARY KEY (id, occurred_at)
) PARTITION BY RANGE (occurred_at);

CREATE TABLE IF NOT EXISTS aac.tablet_events_default
  PARTITION OF aac.tablet_events DEFAULT;

CREATE TABLE IF NOT EXISTS aac.tablet_events_2026_08
  PARTITION OF aac.tablet_events
  FOR VALUES FROM ('2026-08-01') TO ('2026-09-01');

CREATE UNIQUE INDEX IF NOT EXISTS aac_tablet_events_client_event_id
  ON aac.tablet_events (client_event_id, occurred_at);
CREATE INDEX IF NOT EXISTS aac_idx_tablet_events_child
  ON aac.tablet_events (child_id, occurred_at DESC);

ALTER TABLE aac.boards OWNER TO auxel_aac;
ALTER TABLE aac.tiles OWNER TO auxel_aac;
ALTER TABLE aac.phrases OWNER TO auxel_aac;
ALTER TABLE aac.child_board_settings OWNER TO auxel_aac;
ALTER TABLE aac.tablet_events OWNER TO auxel_aac;
ALTER TABLE aac.tablet_events_default OWNER TO auxel_aac;
ALTER TABLE aac.tablet_events_2026_08 OWNER TO auxel_aac;

GRANT SELECT, INSERT, UPDATE, DELETE ON aac.boards TO auxel_aac;
GRANT SELECT, INSERT, UPDATE, DELETE ON aac.tiles TO auxel_aac;
GRANT SELECT, INSERT, UPDATE, DELETE ON aac.phrases TO auxel_aac;
GRANT SELECT, INSERT, UPDATE, DELETE ON aac.child_board_settings TO auxel_aac;
GRANT SELECT, INSERT, UPDATE, DELETE ON aac.tablet_events TO auxel_aac;
