# ADR 003: Voice schema and object-key dual-write

**Status:** Accepted  
**Date:** 2026-08-05  
**Deciders:** Architecture / Security

## Context

Migration `035` reserved the `voice` PostgreSQL schema and the `auxel_voice`
NOLOGIN role, but voice-owned data still lives in shared `public` tables and in
the child profile JSON document. Reference audio also uses the unscoped
`voice-samples/{childId}.{ext}` object-store prefix.

The future `voice-api` cannot own its data safely while the monolith remains the
only writer and schema owner. Moving tables in place would make rollback risky,
so this decision introduces a time-bounded shadow and dual-write phase.

## Owned data

The voice domain owns these records:

- enrollment and consent metadata currently embedded in
  `public.child_profiles.communication_board.voice`;
- privacy-safe `public.voice_usage_events`;
- non-identity `public.voice_system_events`;
- global and child-specific `public.pronunciation_overrides`;
- reference audio under `voice-samples/{childId}.{ext}`.

Child identity remains owned by the profile domain. Voice tables store
`child_id` as a soft reference and do not add cross-schema foreign keys.

## Decision

1. Migration `040_voice_schema_dual_write.sql` creates shadow tables under
   `voice` without moving or renaming the public tables.
2. `voice.enrollments` stores the voice subset of child-profile metadata and the
   canonical reference object key.
3. `voice.voice_usage_events`, `voice.voice_system_events`, and
   `voice.pronunciation_overrides` mirror their public counterparts.
4. `VOICE_SCHEMA_DUAL_WRITE=true` enables database shadow writes. The default is
   off so application rollout can precede migration rollout safely.
5. Public and shadow database changes execute in the same transaction.
6. Shadow database failures are fail-closed: the public write is rolled back and
   a low-cardinality failure metric plus structured log are emitted.
7. Reads remain on public tables and child-profile JSON during the soak period.
8. `VOICE_OBJECT_DUAL_WRITE=true` writes reference audio to both the legacy key
   and the new `voice/voice-samples/{childId}.{ext}` key.
9. Object writes use compensation on failure. A failed second write restores or
   removes the first write so callers never receive false success.
10. Object reads stay on the legacy key during the soak. The new key may be used
    as a read fallback to verify migration without making it authoritative.
11. Deletes remove both keys while dual-write is enabled. A delete must be
    idempotent because rollback and cleanup can repeat it.
12. Backfill is advisory-locked and repeatable. Operators enable application
    dual-write before the final delta pass.

## Enrollment representation

`voice.enrollments` has one row per child and stores:

- caregiver consent timestamp;
- enrollment status and enrollment identifier;
- enrollment clip count;
- reference-audio URL and canonical object key;
- selected TTS mode and default tone;
- creation and update timestamps.

The row deliberately excludes child names, caregiver identity, raw audio,
spoken text, and model embeddings.

## Privacy

The new schema preserves existing telemetry privacy classes and constraints.
No migration copies raw voice samples into PostgreSQL. Object metadata contains
only the numeric child reference and the fixed `voice-sample` kind.

Consistency tools may compare counts, IDs, hashes, and object existence. They
must not print audio, text, enrollment IDs, or object contents.

## Rollout

1. Deploy application code with both flags disabled.
2. Apply migrations `035` and `040` as the database owner.
3. Enable `VOICE_SCHEMA_DUAL_WRITE=true`.
4. Enable `VOICE_OBJECT_DUAL_WRITE=true`.
5. Re-run the idempotent database backfill/delta.
6. Run the database and object-key consistency checks.
7. Observe dual-write metrics and errors for at least seven days.
8. Require zero database divergence and zero missing new object keys for at
   least 48 continuous hours.
9. Approve a separate read-cutover change before changing the source of truth.

## Rollback

- Disable `VOICE_OBJECT_DUAL_WRITE` to return to legacy-only object writes.
- Disable `VOICE_SCHEMA_DUAL_WRITE` to return to public-only database writes.
- Keep shadow data for investigation; do not drop it during an incident.
- Reads remain on legacy locations, so disabling the flags restores the prior
  behavior without a deployment rollback.

## Exit criteria

All conditions are required before read cutover:

1. Both dual-write flags have been enabled for at least seven days or one full
   representative traffic cycle.
2. Database consistency checks report no divergence for 48 continuous hours.
3. Every legacy reference object has a matching new namespaced object.
4. All database insert, update, and delete paths have integration coverage.
5. Object create, replace, read fallback, and delete paths have coverage.
6. No open dual-write incident or firing dual-write alert exists.
7. The `voice-api` service can read the shadow schema with its restricted role.
8. A read-cutover and rollback plan has been reviewed.

## Consequences

- The transition temporarily doubles voice database writes and reference-object
  storage.
- Database dual-write has transactional rollback; object stores require explicit
  compensation and consistency checking.
- The monolith retains temporary DML permission on the `voice` schema.
- Public tables and legacy keys cannot be decommissioned until the exit criteria
  and soak window are satisfied.

## References

- [Service boundaries](../SERVICE_BOUNDARIES.md)
- [Governance](../GOVERNANCE.md)
- [Auth dual-write precedent](002-auth-schema-dual-write.md)
- Migration: `migrations/040_voice_schema_dual_write.sql`
