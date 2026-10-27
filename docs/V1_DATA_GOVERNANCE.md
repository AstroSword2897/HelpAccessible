# V1 data governance (F0.4)

**Status:** Approved by the owner (2026-10-15), with the deletion decisions in section 2. Sections
marked **Legal review** need a qualified reviewer and are not decided here.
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

"Deleted?" means removed by in-app account deletion (S3-3) today. "V1 retention" is the decided rule
(owner, 2026-10-15); where it says "until account deletion", nothing expires the data before the account
is deleted.

| Data | Store | V1 retention | Deleted? | Backup | Leaves AuXel? | Status / action |
|---|---|---|---|---|---|---|
| Child profile, ABC/behavior events, care plan, outcomes, completions, crisis events, Talk tablet events, session logs, adaptive state, Playtime state (41 child-keyed tables) | Postgres `public`, `assessment` | Until account deletion. `DATA_RETENTION.md` lists 90-730 day policies, but the purge worker stays off in V1 (no domain has `purge_authorized`) | Yes, in one transaction; drift-guarded system test | Provider backups / PITR | No | none in V1 |
| Account, sessions, OTPs, invites, therapist links, mail rows, outbox rows | Postgres `public` | Until account deletion | Yes (`SPECIAL_RULE_TABLES`); sessions revoked before and after the transaction | as above | Mail via the mail provider | none |
| Therapist access log (which therapist read which child, when) | Postgres `public` | Until the child's or the therapist's account is deleted | Yes: by child when the family is deleted, and by therapist when the therapist is deleted (owner decision 2026-10-16; S3-4) | as above | No | none |
| **Copy of Talk tablet events (`aac.tablet_events`), board settings** | Postgres `aac` | Until account deletion | **No.** Migration 053 backfills every `public.tablet_events` row, and `AAC_SCHEMA_DUAL_WRITE` keeps copying | as above | No | **Closing (S3-4).** aac-service has no database: the monolith writes these rows (backfill and dual-write in the same transaction), so the monolith deletes them in the deletion transaction (migration 077 grants `SELECT, DELETE` on these two tables only). The dual-write path is unchanged |
| ML platform events (`mlplatform`) | Postgres `mlplatform` | Until account deletion | No (schema unreachable) | as above | No | The app does not feed it yet (`childDataTables.ts:108-111`). Unverified that it is empty in any database; must be closed before anything writes to it |
| Voice samples (enrollment audio) | Object store (S3 or local `uploads/`) | Until account deletion | Yes: durable `pending_object_deletions`, hourly sweeper, 10 s limit per object | Bucket versioning: **unknown** (provider not chosen) | No | Confirm bucket versioning does not keep deleted objects |
| **Voice embeddings (speaker latents)** | voice-service disk, `cache/embeddings/**.pt` (`voice-service/main.py:286-417`) | Until account deletion | **No.** voice-service has no delete endpoint | Whatever backs the volume | No | **Gap.** A service-token delete endpoint that removes the enrollment and reference latents; deletion calls it and records pending on failure |
| **Event-stream copies** (envelopes with `childId`, `speakText`) | Redis Stream, written by `shared/events/publish.ts` with plain `XADD` | **30 days** | **No** | Redis persistence, if enabled | No | **Gap.** Writes cap the stream with `XADD MAXLEN ~`; a daily job trims entries older than 30 days (`XTRIM MINID`) and removes entries for children of deleted accounts (from the tombstone), so those last at most one day after deletion |
| Sessions (production store) | Redis | Session max age | Yes (revoked twice) | as above | No | none |
| Backups / PITR | Database provider | The provider's window | n/a | n/a | Provider | **Gap.** A restore brings deleted accounts back. Fix: tombstone + restore hook (section 2.1) |
| Logs | Loki, stdout | DECISION (unset in `loki-config.yaml`) | n/a | n/a | No | Logs a response-body preview filtered by a 14-key denylist (`server/index.ts`). Replace with an allowlist + pino `redact` (plan 6A) |
| Traces, metrics | OTel collector -> Tempo / Prometheus | Tempo 48 h; Prometheus default | n/a | n/a | No | Child ids appear only as an HMAC hash on spans (`telemetryIds.ts`). No metric label may carry an id (plan 6A.3) |
| Client RUM (Playtime) | Postgres aggregate | n/a (no ids) | holds no ids | n/a | No | The route rejects `childId` |
| Retention analytics (planned) | Postgres aggregate | DECISION | holds no ids | n/a | No | **Legal review** before building (section 5) |
| RAG evidence and feedback (planned, off in V1) | Postgres | DECISION | Yes, required: a mark is tied to a recommendation computed for a child, so it is child-linked and joins the deletion list | as above | No (V1 RAG makes no external call) | Classify in `childDataTables.ts` when the migration is written |
| Routines and photos (post-V1) | Postgres + object store | Until account deletion | Must join the deletion list in the same change (R4) | as above | No | Post-V1 |
| Operator test inbox (`email_inbox_messages`) | Postgres | DECISION | Not account data | as above | Mail provider | What may land there is a **Legal review** question |

**Account deletion is not complete for V1** until the four gaps above are closed: `aac` copies, voice
embeddings, Redis stream copies and restore resurrection.

### 2.1 Tombstone and restore hook

- Account deletion writes `account_deletions (account_id, child_ids, deleted_at, reason)` in the same
  transaction as the row deletes. `child_ids` is recorded because stream entries carry `childId`, and the
  account-to-child link is gone once the rows are deleted. `reason` is a fixed set (`user_request`,
  `operator`), not free text. The table holds integer ids only, and is never deleted by account deletion.
- **The tombstone must outlive the restore.** Restoring a backup taken before a deletion also restores
  `account_deletions` as it was then, without that deletion's row. The restore procedure therefore
  (1) exports `account_deletions` from the database being replaced, (2) restores, (3) merges the export
  back, and (4) re-runs full account deletion (all stores, not only Postgres) for every account in it.
  Step 4 is idempotent: an account already gone deletes nothing.
- A restore is not reported complete until step 4 has finished. The drill (gate REL-5) restores a
  pre-deletion backup and checks nothing of the deleted account is readable.

### 2.2 Non-goals (V1)

- No automatic 90/365-day row expiry; the purge worker stays off.
- No cross-schema `DELETE` grants to the monolith beyond the two child-keyed `aac` tables (revised 2026-10-15).
- No change to the `aac` dual-write path until the aac-service deletion endpoint is live and tested.

## 3. External egress

| Destination | What is sent | Gate |
|---|---|---|
| Mail provider (Mailgun) | Account email, invite and OTP mail | Needed for sign-in and invites |
| OpenAI (assessment analysis) | Assessment answers | **Off in production** (A-8, registry flag) until a protected flow is approved |
| Alertmanager receivers (PagerDuty, Slack) | Alert names and labels only | Labels must not carry ids (plan 6A.3) |
| RAG sources | Nothing in V1 (offline ingestion CLI, Postgres-only retrieval) | ADR required before any external call |
| Avatar images and fonts | **Nothing** since D-2 (2026-10-23). Before that, the tablet and dashboards loaded `api.dicebear.com/…?seed=<child's name>` and Google Fonts | Bundled in `client/public/avatars` and `client/public/fonts` (licences in `client/public/THIRD_PARTY_LICENSES.md`) |

An egress test in staging (plan 6A.8) fails on any other destination.

## 4. Decisions

Decided (owner, 2026-10-15):

1. **Retention enforcement:** purge worker off in V1; retention is "until account deletion" (section 2).
2. **Redis stream:** 30 days, `MAXLEN ~` on write plus a daily trim and deleted-account cleanup.
3. **Restore:** tombstone table plus a restore hook that re-runs deletion (section 2.1).
4. **`aac` deletion owner:** the main app, in the deletion transaction (revised 2026-10-15: aac-service has no database access; the main app writes these rows).

Still open:

5. The stream's `MAXLEN ~` cap (proposed: 1,000,000 entries, sized after a staging measurement).
6. Whether stream entries should carry `speakText` at all.
7. Log, trace and metric retention values (plan 6A.3).

## 5. Audience and consent (Legal review)

Not decided here. The reviewer is asked to determine:

- Whether the app is directed to children for COPPA purposes, and whether it belongs in the App Store
  Kids Category. The child uses Talk; the account holder is a caregiver.
- What verifiable parental consent, if any, the caregiver sign-up must collect, and for which data.
- Whether Talk text (what a child said through AAC) and voice samples need a stricter class than
  "behavioral".
- Whether V1's "kept until account deletion" rule (section 2) is acceptable for each data class, given
  that the 90-730 day policies in `DATA_RETENTION.md` are not enforced.
- Whether the first-party retention measure (plan section 6) is allowed, and on what terms: aggregate only,
  no identifiers, small cells suppressed, a stated retention period, no third-party SDKs.
- What the operator test inbox may receive.

### 5.1 Setup and responsibility record (D-1, 2026-10-23)
**What is stored:** `child_profiles.setup_acknowledged_at`, a timestamp per child. It records when the caregiver
named the child and confirmed "I manage this child's data and understand AuXel is not emergency or medical care".
Nothing else is stored: no text and no IP address.

**Why:**
- the caregiver workflow is "set up" only when this acknowledgement exists;
- before D-1 it lived only in the browser (`localStorage`), and any account with a child counted as set up;
- sign-up creates a child, so setup was always "complete".

**Who sets it:** only the server, when the child's owner sends `acknowledgeSetup: true` to `PUT /api/child-profile`.
A timestamp sent by a client is never accepted (the field is not in the input schema). Another family's request is
refused (403).

**Retention:** deleted with the child (account deletion removes `child_profiles`). Existing children without it are
asked once.

**Not in scope:** whether this counts as verifiable parental consent is the legal question above. This record is
the caregiver's acknowledgement, not a consent mechanism.

## 6. Retention measurement

Today nothing measures user retention. There is no analytics SDK, and the only client telemetry is the
aggregate Playtime RUM route, which has no `childId`. The planned measure is computed inside Postgres into
a table with no user or child identifiers, and it is not built until section 5 is answered.
