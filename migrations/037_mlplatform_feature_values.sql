-- 037_mlplatform_feature_values.sql
-- Point-in-time feature values warehouse (offline). Apply after 036.
-- RFC: docs/adr/001-mlplatform-schema-objects.md

CREATE TABLE IF NOT EXISTS mlplatform.feature_values_raw (
    feature_view         VARCHAR(128) NOT NULL,
    entity_type          VARCHAR(64) NOT NULL,
    entity_id            TEXT NOT NULL,
    feature_timestamp    TIMESTAMPTZ NOT NULL,
    feature_name         VARCHAR(128) NOT NULL,
    feature_value        DOUBLE PRECISION,
    feature_value_string TEXT,
    feature_value_json   JSONB,
    ttl_hours            INTEGER,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    version              INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY (
        feature_view,
        entity_type,
        entity_id,
        feature_timestamp,
        feature_name,
        version
    )
) PARTITION BY RANGE (feature_timestamp);

CREATE TABLE IF NOT EXISTS mlplatform.feature_values_raw_2026_07
    PARTITION OF mlplatform.feature_values_raw
    FOR VALUES FROM ('2026-07-01') TO ('2026-08-01');

CREATE TABLE IF NOT EXISTS mlplatform.feature_values_raw_default
    PARTITION OF mlplatform.feature_values_raw DEFAULT;

CREATE INDEX IF NOT EXISTS idx_feature_values_raw_lookup
    ON mlplatform.feature_values_raw (
        feature_view, entity_type, entity_id, feature_timestamp DESC
    );
CREATE INDEX IF NOT EXISTS idx_feature_values_raw_timestamp
    ON mlplatform.feature_values_raw (feature_timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_feature_values_raw_view
    ON mlplatform.feature_values_raw (feature_view, feature_timestamp DESC);

ALTER TABLE mlplatform.feature_values_raw OWNER TO auxel_mlplatform;
ALTER TABLE mlplatform.feature_values_raw_2026_07 OWNER TO auxel_mlplatform;
ALTER TABLE mlplatform.feature_values_raw_default OWNER TO auxel_mlplatform;

GRANT SELECT, INSERT, UPDATE, DELETE ON mlplatform.feature_values_raw TO auxel_mlplatform;
GRANT SELECT, INSERT, UPDATE, DELETE ON mlplatform.feature_values_raw_2026_07 TO auxel_mlplatform;
GRANT SELECT, INSERT, UPDATE, DELETE ON mlplatform.feature_values_raw_default TO auxel_mlplatform;
