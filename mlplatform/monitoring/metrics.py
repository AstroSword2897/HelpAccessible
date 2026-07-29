"""Prometheus metric name stubs for the ML platform."""

from __future__ import annotations

METRIC_NAMES = {
    "events_ingested_total": "Counter of events written to events_raw",
    "events_duplicate_total": "Counter of registry conflicts (replays)",
    "events_poison_total": "Counter of invalid stream entries ACKed",
    "ingest_lag_seconds": "Histogram of occurredAt → ingestion delay",
    "feature_pipeline_duration_seconds": "Histogram of feature job duration",
    "feature_freshness_hours": "Gauge of hours since last feature_values_raw write",
    "backfill_rows_total": "Counter of backfill rows processed",
    "quality_check_fail_total": "Counter of failed quality checks",
}


def describe_metrics() -> dict[str, str]:
    return dict(METRIC_NAMES)


try:
    from prometheus_client import Counter, Gauge, Histogram

    events_ingested_total = Counter(
        "mlplatform_events_ingested_total", "Events written to events_raw"
    )
    events_duplicate_total = Counter(
        "mlplatform_events_duplicate_total", "Registry conflict / replay skips"
    )
    events_poison_total = Counter(
        "mlplatform_events_poison_total", "Invalid stream entries ACKed"
    )
    ingest_lag_seconds = Histogram(
        "mlplatform_ingest_lag_seconds", "occurredAt to ingest lag"
    )
    feature_freshness_hours = Gauge(
        "mlplatform_feature_freshness_hours",
        "Hours since last feature_values_raw write",
        ["feature_view"],
    )
except ImportError:  # pragma: no cover
    events_ingested_total = None
    events_duplicate_total = None
    events_poison_total = None
    ingest_lag_seconds = None
    feature_freshness_hours = None
