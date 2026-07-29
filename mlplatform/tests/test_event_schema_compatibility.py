"""Contract tests: Python adapter stays compatible with shared/events/schemas.ts.

TypeScript Zod in shared/events/schemas.ts is the source of truth. These fixtures
mirror the three published *.v1 shapes so a TS change without updating fixtures
fails here.
"""

from __future__ import annotations

import re
from pathlib import Path

import pytest

from mlplatform.etl.envelope import (
    KNOWN_EVENT_TYPES,
    envelope_to_events_raw_row,
    is_known_event_type,
)

REPO_ROOT = Path(__file__).resolve().parents[2]
SCHEMAS_TS = REPO_ROOT / "shared" / "events" / "schemas.ts"

# Minimal valid payloads matching shared/events/schemas.ts field names.
COMMUNICATION_TAP = {
    "type": "communication_tap.logged.v1",
    "eventId": "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
    "occurredAt": "2026-07-29T10:00:00.000Z",
    "childId": 1,
    "payload": {
        "tabletEventId": 10,
        "clientEventId": "client-1",
        "boardId": "daily",
        "tileId": "tile-1",
        "speakText": "hello",
        "tileKind": "word",
        "page": 0,
    },
}

BEHAVIOR_EVENT = {
    "type": "behavior_event.created.v1",
    "eventId": "bbbbbbbb-bbbb-4ccc-8ddd-eeeeeeeeeeee",
    "occurredAt": "2026-07-29T11:00:00.000Z",
    "childId": 2,
    "payload": {
        "behaviorEventId": 99,
        "severity": "medium",
        "antecedent": "Transition",
        "observedBehavior": "Crying",
        "consequence": "Break offered",
    },
}

CRISIS_FIRED = {
    "type": "crisis.fired.v1",
    "eventId": "cccccccc-bbbb-4ccc-8ddd-eeeeeeeeeeee",
    "occurredAt": "2026-07-29T12:00:00.000Z",
    "childId": 3,
    "payload": {
        "crisisEventId": 5,
        "triggerType": "child_safety_signal",
        "severity": "critical",
        "triggerPayload": {"tileId": "sos"},
    },
}


def test_known_types_match_schemas_ts_auxel_event_types():
    text = SCHEMAS_TS.read_text(encoding="utf-8")
    # Extract string literals inside AUXEL_EVENT_TYPES array.
    block = re.search(
        r"AUXEL_EVENT_TYPES\s*=\s*\[(.*?)\]\s*as const",
        text,
        re.DOTALL,
    )
    assert block, "Could not find AUXEL_EVENT_TYPES in shared/events/schemas.ts"
    ts_types = set(re.findall(r'"([^"]+)"', block.group(1)))
    assert ts_types == set(KNOWN_EVENT_TYPES), (
        f"Python KNOWN_EVENT_TYPES {set(KNOWN_EVENT_TYPES)} "
        f"!= TypeScript AUXEL_EVENT_TYPES {ts_types}"
    )


@pytest.mark.parametrize(
    "envelope",
    [COMMUNICATION_TAP, BEHAVIOR_EVENT, CRISIS_FIRED],
    ids=["communication_tap", "behavior_event", "crisis_fired"],
)
def test_v1_envelopes_map_and_are_known(envelope):
    assert is_known_event_type(envelope["type"])
    row = envelope_to_events_raw_row(envelope)
    assert row["event_type"] == envelope["type"]
    assert row["entity_id"] == str(envelope["childId"])
    assert row["payload"] == envelope["payload"]


def test_schemas_ts_documents_payload_field_names():
    """Guardrail: critical payload keys from Zod still appear in schemas.ts."""
    text = SCHEMAS_TS.read_text(encoding="utf-8")
    for key in (
        "speakText",
        "tileKind",
        "observedBehavior",
        "triggerType",
        "triggerPayload",
        "tabletEventId",
        "behaviorEventId",
        "crisisEventId",
    ):
        assert key in text, f"Expected payload field {key!r} in schemas.ts"
