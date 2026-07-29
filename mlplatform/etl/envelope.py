"""Map Auxel Redis stream envelopes to mlplatform.events_raw row dicts.

Source of truth for shapes: shared/events/schemas.ts (see contract tests).
"""

from __future__ import annotations

import json
from datetime import datetime, timezone
from typing import Any, Mapping, MutableMapping, Optional

# Keep in sync with shared/events/schemas.ts AUXEL_EVENT_TYPES.
KNOWN_EVENT_TYPES = frozenset(
    {
        "communication_tap.logged.v1",
        "behavior_event.created.v1",
        "crisis.fired.v1",
    }
)

REQUIRED_ENVELOPE_KEYS = frozenset({"type", "eventId", "occurredAt", "childId", "payload"})


class EnvelopeMappingError(ValueError):
    """Envelope failed structural checks required for warehouse insert."""


def _parse_occurred_at(value: str) -> datetime:
    # Accept trailing Z (Auxel Zod datetime strings).
    normalized = value.replace("Z", "+00:00") if value.endswith("Z") else value
    dt = datetime.fromisoformat(normalized)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt


def envelope_to_events_raw_row(
    envelope: Mapping[str, Any],
    *,
    source_offset: Optional[str] = None,
    source_partition: Optional[int] = None,
) -> dict[str, Any]:
    """Convert a parsed Auxel envelope into an events_raw insert dict.

    Does not enforce UUID type on eventId — warehouse stores TEXT.
    """
    missing = REQUIRED_ENVELOPE_KEYS - envelope.keys()
    if missing:
        raise EnvelopeMappingError(f"missing envelope keys: {sorted(missing)}")

    event_type = envelope["type"]
    if not isinstance(event_type, str) or not event_type:
        raise EnvelopeMappingError("type must be a non-empty string")

    event_id = envelope["eventId"]
    if not isinstance(event_id, str) or not event_id.strip():
        raise EnvelopeMappingError("eventId must be a non-empty string")

    child_id = envelope["childId"]
    if not isinstance(child_id, int) or child_id <= 0:
        raise EnvelopeMappingError("childId must be a positive int")

    occurred_at = envelope["occurredAt"]
    if not isinstance(occurred_at, str):
        raise EnvelopeMappingError("occurredAt must be a string")

    payload = envelope["payload"]
    if not isinstance(payload, Mapping):
        raise EnvelopeMappingError("payload must be an object")

    try:
        event_timestamp = _parse_occurred_at(occurred_at)
    except ValueError as exc:
        raise EnvelopeMappingError(f"invalid occurredAt: {occurred_at}") from exc

    row: dict[str, Any] = {
        "event_id": event_id.strip(),
        "event_type": event_type,
        "entity_type": "child",
        "entity_id": str(child_id),
        "event_timestamp": event_timestamp,
        "payload": dict(payload),
        "metadata": {
            "known_event_type": event_type in KNOWN_EVENT_TYPES,
            "auxel_envelope_keys": sorted(envelope.keys()),
        },
        "source_partition": source_partition,
        "source_offset": source_offset,
        "dedup_key": event_id.strip(),
        "processed": False,
    }
    return row


def parse_stream_json_field(data: Mapping[str, Any]) -> MutableMapping[str, Any]:
    """Extract the frozen Redis Streams field `json` (EVENTS.md)."""
    if "json" not in data:
        raise EnvelopeMappingError("stream entry missing required field 'json'")
    raw = data["json"]
    if isinstance(raw, (bytes, bytearray)):
        raw = raw.decode("utf-8")
    if isinstance(raw, str):
        try:
            parsed = json.loads(raw)
        except json.JSONDecodeError as exc:
            raise EnvelopeMappingError("stream json field is not valid JSON") from exc
    elif isinstance(raw, Mapping):
        parsed = dict(raw)
    else:
        raise EnvelopeMappingError("stream json field has unsupported type")
    if not isinstance(parsed, MutableMapping):
        raise EnvelopeMappingError("stream json must decode to an object")
    return parsed


def is_known_event_type(event_type: str) -> bool:
    return event_type in KNOWN_EVENT_TYPES
