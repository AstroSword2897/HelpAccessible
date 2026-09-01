# Data retention defaults

Initial retention defaults for AuXel telemetry and clinical-adjacent event stores.
Seeded in `data_retention_policies` by migration `042_storage_indexes_and_retention.sql`.

| Domain | Privacy class | Retain (days) | Notes |
|--------|---------------|---------------|-------|
| `voice_usage_events` | behavioral | 90 | Consent-gated; no speech content |
| `voice_system_events` | system | 180 | No child id |
| `tablet_events` | behavioral | 365 | Structured tablet payloads |
| `session_logs` | behavioral | 365 | Prefer structured `payload`; `details` dual-write |
| `adaptive_events` | behavioral | 365 | Hot event log; current + checkpoints retained longer |
| `crisis_events` | safety_audit | 730 | **Do not auto-purge** without legal review |
| `instructional_decisions` | behavioral | 365 | Append-only permission log; child-scoped |
| `instructional_review_queue` | behavioral | 365 after `decided_at`; open rows `wouldDelete: false` | Human review queue |
| `behavior_events` | behavioral | pending review | See [`BEHAVIOR_DATA_RETENTION_GATE.md`](BEHAVIOR_DATA_RETENTION_GATE.md) |
| `care_plan_items` | behavioral | pending review | Gate doc required before purge |
| `outcome_snapshots` | behavioral | pending review | Gate doc required before purge |
| `intervention_completions` | behavioral | pending review | Gate doc required before purge |
| `care_plan_replace_audit` | safety_audit | purge_blocked | Do not auto-purge without legal review |

## Worker

Dry-run only (no deletes in this phase):

```bash
DATABASE_URL=... npx tsx scripts/retention-dry-run.ts
```

Crisis candidates are counted but flagged `wouldDelete: false`.

## Weekly table-size check (E3)

Track growth of hot tables with:

```sql
SELECT relname,
       pg_size_pretty(pg_total_relation_size(c.oid)) AS total
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND relname IN (
    'adaptive_state_snapshots', 'adaptive_audit_events', 'adaptive_events',
    'adaptive_state_current', 'session_logs', 'tablet_events',
    'voice_usage_events', 'voice_system_events'
  )
ORDER BY pg_total_relation_size(c.oid) DESC;
```

Capture a baseline before adaptive V2 cutover; remeasure at +30d.

## Never store

- Raw audio in analytics tables
- Unrestricted free-text clinical notes in `voice_*`
- Cross-child aggregates without authz

See also: [TTS failure alerts](./runbooks/tts-failure-alerts.md).
