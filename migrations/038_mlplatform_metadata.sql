-- 038_mlplatform_metadata.sql
-- Feature ops metadata, MLflow linkage, dataset versions. Apply after 037.
-- RFC: docs/adr/001-mlplatform-schema-objects.md

CREATE TABLE IF NOT EXISTS mlplatform.feature_metadata (
    feature_view          VARCHAR(128) PRIMARY KEY,
    description           TEXT,
    owner                 VARCHAR(128) NOT NULL,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    version               INTEGER NOT NULL DEFAULT 1,
    schema_json           JSONB NOT NULL DEFAULT '{}'::jsonb,
    transformation_code   TEXT,
    data_source           VARCHAR(256),
    freshness_sla_hours   INTEGER,
    pii                   BOOLEAN NOT NULL DEFAULT FALSE,
    retention_days        INTEGER NOT NULL DEFAULT 730
);

CREATE TABLE IF NOT EXISTS mlplatform.feature_versions (
    version_id            BIGSERIAL PRIMARY KEY,
    feature_view          VARCHAR(128) NOT NULL
        REFERENCES mlplatform.feature_metadata (feature_view),
    version               INTEGER NOT NULL,
    change_type           VARCHAR(32) NOT NULL,
    change_description    TEXT,
    applied_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    applied_by            VARCHAR(128),
    schema_snapshot       JSONB NOT NULL DEFAULT '{}'::jsonb,
    transformation_hash   VARCHAR(64),
    affected_entities     BIGINT,
    UNIQUE (feature_view, version)
);

CREATE TABLE IF NOT EXISTS mlplatform.feature_statistics (
    stat_id               BIGSERIAL PRIMARY KEY,
    feature_view          VARCHAR(128) NOT NULL
        REFERENCES mlplatform.feature_metadata (feature_view),
    feature_name          VARCHAR(128) NOT NULL,
    entity_type           VARCHAR(64),
    window_start          TIMESTAMPTZ NOT NULL,
    window_end            TIMESTAMPTZ NOT NULL,
    row_count             BIGINT NOT NULL,
    null_count            BIGINT,
    null_rate             DOUBLE PRECISION,
    mean_value            DOUBLE PRECISION,
    std_value             DOUBLE PRECISION,
    min_value             DOUBLE PRECISION,
    max_value             DOUBLE PRECISION,
    median_value          DOUBLE PRECISION,
    p95_value             DOUBLE PRECISION,
    p99_value             DOUBLE PRECISION,
    distinct_count        BIGINT,
    histogram             JSONB,
    computed_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (feature_view, feature_name, window_start)
);

CREATE INDEX IF NOT EXISTS idx_feature_stats_window
    ON mlplatform.feature_statistics (window_start, window_end);

CREATE TABLE IF NOT EXISTS mlplatform.feature_lineage (
    lineage_id            BIGSERIAL PRIMARY KEY,
    feature_view          VARCHAR(128) NOT NULL
        REFERENCES mlplatform.feature_metadata (feature_view),
    upstream_table        VARCHAR(256) NOT NULL,
    upstream_columns      TEXT[],
    transformation_type   VARCHAR(64),
    lineage_type          VARCHAR(32) NOT NULL,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS mlplatform.feature_quality (
    quality_id            BIGSERIAL PRIMARY KEY,
    feature_view          VARCHAR(128) NOT NULL
        REFERENCES mlplatform.feature_metadata (feature_view),
    check_timestamp       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    check_type            VARCHAR(64) NOT NULL,
    status                VARCHAR(16) NOT NULL,
    metric_value          DOUBLE PRECISION,
    threshold_value       DOUBLE PRECISION,
    deviation             DOUBLE PRECISION,
    details               JSONB,
    alert_sent            BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE INDEX IF NOT EXISTS idx_feature_quality_status
    ON mlplatform.feature_quality (check_timestamp, status);

CREATE TABLE IF NOT EXISTS mlplatform.feature_backfills (
    backfill_id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    feature_view          VARCHAR(128) NOT NULL
        REFERENCES mlplatform.feature_metadata (feature_view),
    start_timestamp       TIMESTAMPTZ NOT NULL,
    end_timestamp         TIMESTAMPTZ NOT NULL,
    status                VARCHAR(16) NOT NULL DEFAULT 'pending',
    rows_processed        BIGINT NOT NULL DEFAULT 0,
    rows_failed           BIGINT NOT NULL DEFAULT 0,
    started_at            TIMESTAMPTZ,
    completed_at          TIMESTAMPTZ,
    error_message         TEXT,
    triggered_by          VARCHAR(128),
    created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS mlplatform.mlflow_experiment_features (
    experiment_id         VARCHAR(64) NOT NULL,
    run_id                VARCHAR(64) NOT NULL,
    feature_view          VARCHAR(128) NOT NULL
        REFERENCES mlplatform.feature_metadata (feature_view),
    feature_version       INTEGER,
    snapshot_timestamp    TIMESTAMPTZ,
    UNIQUE (run_id, feature_view)
);

-- Dataset identity: connects feature versions + event window to training runs.
CREATE TABLE IF NOT EXISTS mlplatform.dataset_versions (
    dataset_id            TEXT PRIMARY KEY,
    dataset_name          VARCHAR(256) NOT NULL,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_by            VARCHAR(128),
    event_window_start    TIMESTAMPTZ,
    event_window_end      TIMESTAMPTZ,
    feature_versions      JSONB NOT NULL DEFAULT '{}'::jsonb,
    metadata              JSONB NOT NULL DEFAULT '{}'::jsonb,
    description           TEXT
);

CREATE INDEX IF NOT EXISTS idx_dataset_versions_created
    ON mlplatform.dataset_versions (created_at DESC);

ALTER TABLE mlplatform.feature_metadata OWNER TO auxel_mlplatform;
ALTER TABLE mlplatform.feature_versions OWNER TO auxel_mlplatform;
ALTER TABLE mlplatform.feature_statistics OWNER TO auxel_mlplatform;
ALTER TABLE mlplatform.feature_lineage OWNER TO auxel_mlplatform;
ALTER TABLE mlplatform.feature_quality OWNER TO auxel_mlplatform;
ALTER TABLE mlplatform.feature_backfills OWNER TO auxel_mlplatform;
ALTER TABLE mlplatform.mlflow_experiment_features OWNER TO auxel_mlplatform;
ALTER TABLE mlplatform.dataset_versions OWNER TO auxel_mlplatform;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA mlplatform TO auxel_mlplatform;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA mlplatform TO auxel_mlplatform;
