"""Communication daily feature view stub.

Source query targets mlplatform.feature_values_raw.
Requires Feast + Postgres offline store to materialize; safe as documentation/code sample.
"""

from __future__ import annotations

from datetime import timedelta

try:
    from feast import Entity, FeatureView, Field
    from feast.types import Float64, Int64
    from feast.infra.offline_stores.contrib.postgres_offline_store.postgres_source import (
        PostgreSQLSource,
    )
except ImportError:  # pragma: no cover - optional dependency
    child = None
    communication_daily = None
    SOURCE_QUERY = """
        SELECT
            entity_id::text AS child_id,
            feature_timestamp AS event_timestamp,
            created_at,
            feature_name,
            feature_value
        FROM mlplatform.feature_values_raw
        WHERE feature_view IN ('communication_events_daily', 'aac_tile_counts_daily')
    """
else:
    child = Entity(name="child_id", join_keys=["child_id"])

    SOURCE_QUERY = """
        SELECT
            entity_id::text AS child_id,
            feature_timestamp AS event_timestamp,
            created_at,
            feature_name,
            feature_value
        FROM mlplatform.feature_values_raw
        WHERE feature_view IN ('communication_events_daily', 'aac_tile_counts_daily')
    """

    source = PostgreSQLSource(
        name="communication_events_source",
        query=SOURCE_QUERY,
        timestamp_field="event_timestamp",
        created_timestamp_column="created_at",
    )

    communication_daily = FeatureView(
        name="communication_events_daily",
        entities=[child],
        ttl=timedelta(days=365),
        schema=[
            Field(name="total_events", dtype=Int64),
            Field(name="abc_severity_count", dtype=Int64),
            Field(name="abc_severity_avg", dtype=Float64),
            Field(name="adherence_percentage", dtype=Float64),
            Field(name="unique_words", dtype=Int64),
            Field(name="new_words", dtype=Int64),
            Field(name="vocabulary_growth_rate", dtype=Float64),
            Field(name="time_since_last_increase_hours", dtype=Int64),
        ],
        online=True,
        source=source,
    )
