"""Unit tests: Auxel envelope → events_raw row mapping."""

from __future__ import annotations

import json
from datetime import timezone
from pathlib import Path

import pytest

from mlplatform.etl.envelope import (
    EnvelopeMappingError,
    envelope_to_events_raw_row,
    parse_stream_json_field,
)

REPO_ROOT = Path(__file__).resolve().parents[2]
SAMPLE = (
    REPO_ROOT
    / "docs"
    / "samples"
    / "behavioral-learning"
    / "outbox-behavior-event.envelope.json"
)


def test_sample_behavior_envelope_maps_to_events_raw_row():
    envelope = json.loads(SAMPLE.read_text(encoding="utf-8"))
    row = envelope_to_events_raw_row(envelope, source_offset="1700000000000-0")

    assert row["event_id"] == "3f8a1c2d-0000-4000-8000-000000000001"
    assert row["event_type"] == "behavior_event.created.v1"
    assert row["entity_type"] == "child"
    assert row["entity_id"] == "42"
    assert row["event_timestamp"].tzinfo is not None
    assert row["event_timestamp"].astimezone(timezone.utc).isoformat().startswith(
        "2026-07-28T16:00:00"
    )
    assert row["payload"]["behaviorEventId"] == 1337
    assert row["payload"]["severity"] == "high"
    assert row["dedup_key"] == row["event_id"]
    assert row["source_offset"] == "1700000000000-0"
    assert row["processed"] is False
    assert isinstance(row["event_id"], str)  # TEXT warehouse id, not UUID type


def test_parse_stream_json_field_string():
    envelope = {"type": "x", "eventId": "a", "occurredAt": "2026-07-01T00:00:00.000Z", "childId": 1, "payload": {}}
    data = {"json": json.dumps(envelope)}
    parsed = parse_stream_json_field(data)
    assert parsed["eventId"] == "a"


def test_parse_stream_json_field_requires_json_key():
    with pytest.raises(EnvelopeMappingError, match="json"):
        parse_stream_json_field({"type": "nope"})


def test_missing_keys_raise():
    with pytest.raises(EnvelopeMappingError, match="missing"):
        envelope_to_events_raw_row({"type": "behavior_event.created.v1"})


def test_non_uuid_event_id_accepted():
    """Warehouse must accept opaque ids from future producers."""
    row = envelope_to_events_raw_row(
        {
            "type": "behavior_event.created.v1",
            "eventId": "behavior-event-001",
            "occurredAt": "2026-07-01T12:00:00.000Z",
            "childId": 7,
            "payload": {"behaviorEventId": 1, "severity": "low", "antecedent": "a", "observedBehavior": "b", "consequence": "c"},
        }
    )
    assert row["event_id"] == "behavior-event-001"
