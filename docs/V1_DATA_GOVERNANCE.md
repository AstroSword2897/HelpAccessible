# V1 data governance (F0.4)

**Status:** Draft for owner approval (2026-10-15). Sections marked **Legal review** need a qualified
reviewer and are not decided here.
**Sources:** `docs/DATA_RETENTION.md`, `docs/backlog/S3-3-account-deletion.md`,
`server/accountDeletion/childDataTables.ts`, and the code cited per row. Everything below was read from the
repository on 2026-10-15; nothing was checked against a running deployment.

## 1. Rules

- A store that holds child-linked data has a stated retention, a deletion path, and a known backup and
  egress behaviour. A store missing any of these blocks V1 (`v1_intel` §13 final acceptance: data can be
  deleted from every store).
- Account deletion is reported complete only when every store below has removed the account's data, or has
  recorded it as pending in a durable place that a worker drains.
- A new table cannot be added without classifying it in `childDataTables.ts`; the system test fails
  otherwise. A new store outside Postgres (cache, stream, bucket, external service) gets a row here in the
  same change.

## 2. Lifecycle table

"Deleted?" means removed by in-app account deletion (S3-3) today.

| Data | Store | Retention today | Deleted? | Backup | Leaves AuXel? | Status / action |
|---|---|---|---|---|---|---|
| Child profile, ABC/behavior events, care plan, outcomes, completions, crisis events, Talk tablet events, session logs, adaptive state, Playtime state (41 child-keyed tables) | Postgres `public`, `assessment` | Policy says 90-730 days per table (`DATA_RETENTION.md`). **Not enforced:** the purge worker deletes only where `purge_authorized` is true, and no migration sets it | Yes, in one transaction; drift-guarded system test | Provider backups / PITR | No | Retention enforcement is a decision (section 4) |
| Account, sessions, OTPs, invites, therapist links, mail rows, outbox rows | Postgres `public` | Until deletion | Yes (`SPECIAL_RULE_TABLES`); sessions revoked before and after the transaction | as above | Mail via the mail provider | none |
| **Copy of Talk tablet events (`aac.tablet_events`), board settings** | Postgres `aac` | None | **No.** Migration 053 backfills every `public.tablet_events` row, and `AAC_SCHEMA_DUAL_WRITE` keeps copying; the app role has no `DELETE` grant on `aac` | as above | No | **Gap (new).** Grant the app role `DELETE` on the child-keyed `aac` tables and delete them in the same transaction, or have aac-service delete on a call; extend the system test |
| ML platform events (`mlplatform`) | Postgres `mlplatform` | None | No (schema unreachable) | as above | No | The app does not feed it yet (`childDataTables.ts:108-111`). Unverified that it is empty in any database; must be closed before anything writes to it |
| Voice samples (enrollment audio) | Object store (S3 or local `uploads/`) | Until deletion | Yes: durable `pending_object_deletions`, hourly sweeper, 10 s limit per object | Bucket versioning: **unknown** (provider not chosen) | No | Confirm bucket versioning does not keep deleted objects |
| **Voice embeddings (speaker latents)** | voice-service disk, `cache/embeddings/**.pt` (`voice-service/main.py:286-417`) | None | **No.** voice-service has no delete endpoint | Whatever backs the volume | No | **Gap.** Add a service-token `DELETE /enrollments/{id}` that removes the enrollment and reference latents; deletion calls it and records pending on failure |
| **Event-stream copies** (envelopes with `childId`, `speakText`) | Redis Stream, written by `shared/events/publish.ts` with plain `XADD` | None (no `MAXLEN`, no trim job) | **No** | Redis persistence, if enabled | No | **Gap.** `XTRIM MINID` to <= 30 days on a schedule, plus `XDEL` of the account's entries on deletion (DECISION: the window) |
| Sessions (production store) | Redis | Session max age | Yes (revoked twice) | as above | No | none |
| Backups / PITR | Database provider | The provider's window | n/a | n/a | Provider | **Gap.** A restore brings deleted accounts back. Keep a table of hashed deleted-user ids outside the restored data and re-apply deletion after any restore (DECISION) |
| Logs | Loki, stdout | **Unset** in `loki-config.yaml` | n/a | n/a | No | Logs a response-body preview filtered by a 14-key denylist (`server/index.ts`). Replace with an allowlist + pino `redact` (plan 6A) |
| Traces, metrics | OTel collector -> Tempo (48 h) / Prometheus | Tempo 48 h; Prometheus default | n/a | n/a | No | Child ids appear only as an HMAC hash on spans (`telemetryIds.ts`). No metric label may carry an id (plan 6A.3) |
| Client RUM (Playtime) | Postgres aggregate | n/a | holds no ids | n/a | No | The route rejects `childId` |
| Retention analytics (planned) | Postgres aggregate | DECISION | holds no ids | n/a | No | **Legal review** before building (section 5) |
| RAG evidence and feedback (planned, off in V1) | Postgres | DECISION | Feedback refers to a recommendation, not a child; the drift test decides | as above | No (V1 RAG makes no external call) | Classify in `childDataTables.ts` when the migration is written |
| Routines and photos (post-V1) | Postgres + object store | Until deletion | Must join the deletion list in the same change (R4) | as above | No | Post-V1 |
| Operator test inbox (`email_inbox_messages`) | Postgres | None | Not account data | as above | Mail provider | What may land there is a **Legal review** question |

**Account deletion is not complete for V1** until the four gaps above are closed: `aac` copies, voice
embeddings, Redis stream copies and restore resurrection.

## 3. External egress

| Destination | What is sent | Gate |
|---|---|---|
| Mail provider (Mailgun) | Account email, invite and OTP mail | Needed for sign-in and invites |
| OpenAI (assessment analysis) | Assessment answers | **Off in production** (A-8, registry flag) until a protected flow is approved |
| Alertmanager receivers (PagerDuty, Slack) | Alert names and labels only | Labels must not carry ids (plan 6A.3) |
| RAG sources | Nothing in V1 (offline ingestion CLI, Postgres-only retrieval) | ADR required before any external call |

An egress test in staging (plan 6A.8) fails on any other destination.

## 4. Decisions needed from the owner

1. **Retention enforcement.** Either authorize the purge for the non-clinical domains now
   (`voice_usage_events` 90 days, `tablet_events`/`session_logs` 365 days) and schedule the worker, or
   record that V1 keeps these rows until account deletion. Behavior, care-plan and outcome domains stay
   behind `BEHAVIOR_DATA_RETENTION_GATE.md`; `crisis_events` is never auto-purged.
2. **Redis stream window** (proposed 30 days) and whether stream entries should carry `speakText` at all.
3. **Restore tombstone** design: where the hashed ids live and who runs the re-apply step.
4. **`aac` deletion owner:** the monolith (grant `DELETE`) or aac-service (a delete call).
5. **Log, trace and metric retention** values (plan 6A.3).

## 5. Audience and consent (Legal review)

Not decided here. The reviewer is asked to determine:

- Whether the app is directed to children for COPPA purposes, and whether it belongs in the App Store
  Kids Category. The child uses Talk; the account holder is a caregiver.
- What verifiable parental consent, if any, the caregiver sign-up must collect, and for which data.
- Whether Talk text (what a child said through AAC) and voice samples need a stricter class than
  "behavioral".
- Whether the first-party retention measure (plan section 6) is allowed, and on what terms: aggregate only,
  no identifiers, small cells suppressed, a stated retention period, no third-party SDKs.
- What the operator test inbox may receive.

## 6. Retention measurement

Today nothing measures user retention. There is no analytics SDK, and the only client telemetry is the
aggregate Playtime RUM route, which has no `childId`. The planned measure is computed inside Postgres into
a table with no user or child identifiers, and it is not built until section 5 is answered.
