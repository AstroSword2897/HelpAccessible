# S3-3: in-app account deletion that removes the account, its children's data, and every stored object

_Tier A (child data, authentication, irreversible). Branch `feat/s3-account-deletion` from
`origin/main` @ `a6e4ce5`. Plan: ACTIVE PLAN, Step 3 ("in-app account deletion, cascading through
child data and every stored object ... a system test proves nothing child-linked remains, and there
are no orphaned blobs"). Needed for App Store review (Guideline 5.1.1(v): an app that lets people
create an account must let them delete it inside the app). Retention rules properly come from
F0.4 (Step 6); the defaults below are the conservative ones and are marked TO CONFIRM._

## 1. Problem (verified 2026-10-10)

- Accounts are created in the app (`POST /api/auth/signup`). **No route deletes an account or a
  child** (`app.delete` appears only for pronunciation overrides, a play-comm draft and the voice
  sample).
- Even a direct `DELETE FROM users` would fail or leave data behind:
  - `child_profiles.user_id`, `sessions.user_id` and the Learn & Play audit actor columns are
    `NO ACTION`, so the delete is refused;
  - **about 35 tables hold a `child_id` with no foreign key** (`session_logs`, `tablet_events`,
    `behavior_events`, `crisis_events`, `adaptive_*`, `care_plan_items`, `learner_profile`,
    `voice_usage_events`, `lap_star_ledger`, ...). Their rows would stay, attached to an id that no
    longer exists but still holding the child's communication history and ABC notes;
  - `mailboxes`, `mail_provider_connections` and `email_delivery_events` are `SET NULL`: the rows
    survive with no owner, and mail messages carry object-store blob keys;
  - **object-store samples** (`voice-samples/{childId}.*`) aren't touched by any database delete;
  - `outbox_events` payloads contain a child's ABC text (antecedent, behaviour, consequence).

## 2. Intended behaviour

**API.** `DELETE /api/auth/account` with `{ password }`.
- Needs a signed-in session, and the current password again (a stolen session alone can't delete).
- Not available in child mode (the child-mode gate already refuses any route off its allowlist; a
  test pins that).
- Rate limited like the other auth routes.
- Wrong password: 400, nothing changes.
- Success: 200 `{ ok: true }`, the session cookie is cleared, the response says nothing else.

**What is deleted**
- *Caregiver account:*
  - the user, every session (public and the `auth` shadow), reset tokens and codes, the parental
    PIN, child-mode locks, email delivery records and their events, mail connections, mailboxes,
    messages and their blobs, therapist invites and links for their children;
  - **every child profile they own, and every row about those children in every table that has a
    child id**, including the `assessment` schema tables, the outbox rows whose payload names the
    child, and each child's stored voice sample.
- *Therapist account:* the user, sessions, reset data, invites they were sent and links they hold.
  The children and their caregivers' data are not touched.
- *TO CONFIRM (F0.4):* `therapist_access_log` rows naming a deleted therapist are kept: they're
  the caregiver's audit of who looked at their child, and they hold only a numeric id once the user
  is gone. Rows about a deleted child go with the child.

**Order and failure** (revised after review of PR #228; the first version deleted objects first).
1. Look up the user's children and every stored object they own (each child's voice-sample keys,
   the mail blobs).
2. In **one transaction**: record every one of those object keys in `pending_object_deletions`,
   then delete all rows, children's data first, then the user. All or nothing: either the account
   is gone and every object it owned is on record for deletion, or nothing changed.
3. After the commit, delete each object and clear its record. A failure leaves the record (with
   the attempt count and the error) and **doesn't fail the request**: the account is already
   deleted, and the caregiver asked for exactly that.
4. A sweeper retries every remaining record at startup and hourly, oldest first, until each object
   is gone. Object deletes are idempotent (a missing object counts as deleted), so a retry
   converges.

Why not objects first: a failure after some objects were deleted but before the rows left a live
account with its voice samples and mail blobs already missing, and nothing retried unless the
caregiver tried again. Rows first with a durable record means no object is ever orphaned (each one
the account owned is on record until it's gone), and the deletion the caregiver asked for always
completes.

**Refuses rather than leaving data behind.** When `AAC_VIA_SERVICE` is on, child tablet events are
also stored in aac-service (`aac.*`), which the monolith can't erase (no delete API, no grants).
Deletion then answers 501 `ACCOUNT_DELETION_UNAVAILABLE` and changes nothing. Off by default.

**Device.** After a successful response the client clears this device's copies: the tablet event
queue, the voice telemetry queue, the trial outbox, the active-child id and the stored board choice,
then goes to the sign-in page.

**UI.** Account page → "Delete account": a plain-language list of what will be deleted, the
caregiver's password, a typed confirmation (`DELETE`), and a button that stays disabled until both
are present. Errors stay on the page and the form stays usable.

## 3. What is not deleted, and why (recorded, not hidden)

| Item | Why | Owner / next step |
|---|---|---|
| Database backups | Immutable until they expire | F0.4 needs a stated backup retention; the in-app flow says "within the backup retention period" |
| Application logs and traces | Infrastructure retention; request logs carry a numeric user id | F0.4 / ops |
| aac-service data (`aac.*`) | No delete API; refused while that flag is on (above) | Needs a service endpoint before `AAC_VIA_SERVICE` ships |
| mlplatform event tables | The app doesn't write them (ETL not wired); the app role has no grants | Before the ETL is enabled, deletion must run through its role |
| Email provider's own delivery records | Third party | F0.4 provider list |
| OpenAI | No child data goes there with `ASSESSMENT_AI_ANALYSIS` off (VERIFY-4) | n/a |

## 4. Governance

- Apple Guideline 5.1.1(v) and the privacy-label commitments (F0.4, Step 6).
- `docs/v1_intel` §14: no client-only security (the server checks the password and the session).
- Never touches production data: this ticket adds the capability; nothing runs a deletion except a
  signed-in person using it.
- **Irreversible by design.** There is no soft delete and no undo. The UI says so.

## 5. Responsibilities

| Unit | Responsibility |
|---|---|
| `server/accountDeletion/childDataTables.ts` (new) | The list of every table keyed by child (and by user) and how each is deleted; plus the explicit list of schemas the app cannot reach |
| `server/storage/db/accountDeletion.ts` (new) | `deleteAccountData(userId)`: one transaction over that list |
| `server/storage/memory/accountDeletion.ts` (new) | The same for `MemoryStorage` |
| `server/accountDeletion/deleteAccount.ts` (new) | Orchestrates: plan (children, object keys), the storage call (rows and pending-deletion records in one transaction), then the object deletes; typed errors |
| `server/accountDeletion/pendingObjectDeletions.ts` (new) | Deletes recorded objects and clears or annotates each record; used after a deletion and by the sweeper |
| `migrations/075_pending_object_deletions.sql`, `shared/schema.ts` | The `pending_object_deletions` table (object key, requested at, attempts, last error) |
| `server/index.ts` | Runs the sweeper at startup and hourly |
| `server/routes/registerAuthRoutes.ts` | `DELETE /api/auth/account`: session, password, rate limit, errors, cookie |
| `shared/routes.ts` | The route contract |
| `client/src/pages/dashboard/Account.tsx`, `client/src/lib/clearLocalAccountData.ts` | The confirmation UI and the device cleanup |

## 6. Tests (red first)

- **Drift guard (system test, Postgres):** reads `information_schema` for every table in `public`
  and `assessment` with a `child_id` or user column, and fails unless each is in the list or in the
  explicit "cannot reach" list. A new table added without deciding what deletion does fails CI.
- **Deletion system test:**
  - one caregiver with two children, plus a sibling family and a therapist as bystanders;
  - rows seeded in **every** table in the list for both families;
  - after deleting the first caregiver, a query across every table finds **no row for any of their
    ids**, and the bystander family's rows are all still there;
  - object-store samples for the deleted children are gone, and the bystander's remain;
  - sessions (`public` and `auth`) are gone.
- **Atomicity:** a failure part-way through the transaction leaves every row in place.
- **Objects after rows, on record:** the rows and the pending-deletion records commit together;
  an object-store failure still answers 200, leaves the record (attempts, error), and the sweeper
  removes the object and the record later; a failure inside the transaction leaves no records.
- **Route tests:** wrong password, no session, child mode (refused), a therapist account, the
  `AAC_VIA_SERVICE` refusal, the cookie cleared.
- **Memory storage parity:** the same assertions against `MemoryStorage`.
- **Client:** the button stays disabled until the password and `DELETE` are entered; local queues
  are cleared after success; a failed request leaves the form usable.

**Mutations to check:** one table dropped from the list; the transaction removed; the pending
records written outside the transaction; a record cleared when its delete failed; the password
check removed; the child-mode refusal removed.

**Playtime world tables.** `playtime_world_progress`, `playtime_world_customization` and
`playtime_world_reset_audit` (migration 073, on main since #196) are child-keyed and listed with the
others; every listed table must exist. A reset audit row on *another* family's child keeps its
numeric actor id when the actor's account is deleted, as `care_plan_replace_audit` does. 073 created
a foreign key on that actor, which made such a deletion fail; migration 076 drops it (identical file
in PR #218).

## 7. Evidence (2026-10-10)

**Status:** Capability added; the missing in-app deletion (Apple 5.1.1(v)) is closed for V1's
default configuration.

**Classification is complete and enforced.** Every base table in `public` and `assessment` (66 on a
fully migrated database) is listed exactly once:
- 38 deleted by child;
- 22 by special rule;
- 6 non-account, plus `schema_migrations` where present.

The drift guard fails if a table is added without a decision, or a listed one disappears.

**Tests:**
- **Postgres system tests (8/8):**
  - drift guard (2);
  - one family deleted completely while another family and a therapist stay intact. Every
    child-keyed table was seeded for both families; outbox payloads, crisis alert deliveries,
    therapist links, invites and the access log, sessions, reset data, PIN, email and mail rows all
    checked; no orphaned rows (partner responses, assessment responses and shadow scores, delivery
    events, mail messages, attachments and cursors); a lap-theme audit row on the other family's
    child keeps its place with the actor cleared;
  - idempotent repeat;
  - all-or-nothing (a trigger failing the final `users` delete leaves every row).
- **Orchestrator (3):** sessions revoked first, samples next, rows last; an object-store failure
  stops before any row is deleted and a retry finishes; refused when `AAC_VIA_SERVICE` is on.
- **Route (7):** success clears the cookie and deletes the children; wrong or missing password; no
  session; child mode (off the gate's allowlist and refused by the handler); a therapist's own
  account; the 501 refusal.
- **Memory storage (2):** deep scan of the whole store after deletion finds no reference to the
  deleted family; the other family's references are unchanged.
- **Client (7):** the button needs the password and `DELETE`; the server's message is shown and the
  form stays usable; the 501 message; device cleanup removes every `auxel*` key and the three
  IndexedDB databases, leaves other keys, and finishes even if storage throws or a database is
  blocked.

**Real server, real database** (`tsx server/index.ts` on :3111, throwaway database, local Redis):
- signup 201; a Talk session log 201;
- `DELETE /api/auth/account` with a wrong password → 400 "Password is incorrect.";
- with the right password → 200 `{ ok: true }` and `Set-Cookie: auxel_session=; Expires=Thu, 01 Jan
  1970`;
- the old cookie then gets 401 on `/api/auth/me`, and signing in again gets 401;
- the database had 0 rows left for that user's `users`, `child_profiles`, `session_logs` and
  `sessions`.

**Mutation checks** (isolated worktree, clean tree before and after at `2af74d4`; restored with
`git checkout --`). All 9 killed:

| # | Mutation | Killed by |
|---|---|---|
| D1 | `session_logs` dropped from the list | system tests (2) |
| D2 | No transaction | atomicity test |
| D3 | Rows deleted before objects | orchestrator (2) |
| D4 | Password not checked | route test |
| D5 | Handler's child-mode guard removed | route test |
| D6 | Outbox rows kept | system test |
| D7 | Sessions not revoked | orchestrator test |
| D8 | Memory sweep ignores child ids | memory test |
| D9 | aac refusal removed | orchestrator and route (2) |

**Runs:**
- `tsc`: clean; ESLint on the changed files: no issues; banned-copy: OK.
- Local CI mirror (`ci.yml`): 23/23 at `2af74d4` (330 files, 4546 unit tests with Postgres).
  - An earlier run, made while a dev server and a real-server check were running at load average
    24, failed one `server/routing.test.ts` case ("expected 400 to be 404"). A rerun alone failed a
    different case in the same file. That file then passed 3/3 on both `main` and this branch, and
    the full mirror passed alone. The interference wasn't identified; it's recorded here rather than
    dismissed.
- Extra jobs: 10/10, with Semgrep 0 findings.

**Still open (§3):**
- backups, logs and the email provider's records (F0.4);
- aac-service data (refused while that flag is on);
- mlplatform (not written by the app);
- the voice service's cached enrollment files on the GPU host (there's no delete API; this comes
  in with VERIFY-2's `voice_enrollments`, which cascades on the child);
- **TO CONFIRM:** the therapist access-log and care-plan audit rows keep a deleted therapist's
  numeric id.

### Review round (2026-10-13, PR #228)

**Rows first with durable pending object deletions** (§2 revised).
- *Red before:* the orchestrator tests failed (no `pendingObjectDeletions` module; a failed object
  delete threw and left the account in place). The system test's new assertions on
  `pending_object_deletions` failed (no table).
- *Green after:* unit, memory and route tests 13/13; Postgres system test 9/9 on a fresh database
  and again on a reused one.
- *Mutations* (isolated worktree, `git status` clean before and after, restored with
  `git checkout --`). All 3 killed:

  | # | Mutation | Killed by |
  |---|---|---|
  | D1 | Pending records written outside the transaction | system atomicity test |
  | D2 | A record cleared when its delete failed | orchestrator test |
  | D3 | Objects deleted before the rows | 3 orchestrator tests |

**Fixture defect found while doing this.** On a fresh database the generic seeder's default ids
(1) tied family B's `skill_session_logs` row to family A's skill target and B's
`child_mode_locks` row to A's caregiver, so A's deletion removed them and the system test failed.
On a reused database it passed, which is how the first round missed it. Each family's rows now
reference only that family. Not a deletion defect: no real row links two families. A query of
every foreign key from a child-keyed table to a table other than `child_profiles` or `users`
found only `skill_session_logs.skill_target_id`.

**Playtime world tables** (2026-10-14, after #196 merged): required like every other listed table;
the runtime `to_regclass` check is gone. On a fresh database the system test failed with main's 073
("violates foreign key constraint playtime_world_reset_audit_actor_user_id_users_id_fk") and passes
9/9, twice, with 076.

### Review round 3 (2026-10-14): object deletes can't hang, overlap or starve

_Found by the production-readiness audit (F4); confirmed in code._

**Problem.**
- No call to the object store had a time limit (the S3 client's default request timeout is none),
  so one stalled delete held the caregiver's deletion request open, after the rows were already gone.
- Hourly sweeps could overlap and delete the same keys twice (harmless, but wasted and noisy).
- The sweep took the 200 *oldest-requested* records. 200 that fail for good would be retried for
  ever, and every newer record would never be tried.

**Intended behaviour.**
1. Each object delete gets 10 seconds (`OBJECT_DELETE_TIMEOUT_MS`). Running out counts as a failure:
   the record stays, with the error "timed out", for the next sweep. The S3 client also gets
   connection (5 s) and request (10 s) timeouts, so the socket itself doesn't wait for ever.
2. One sweep at a time in a process: a sweep started while one runs shares the running one.
3. The sweep takes records never tried first, then the ones tried longest ago
   (`last_attempt_at NULLS FIRST`, then `requested_at`). A record that keeps failing moves to the
   back, so a newer record is always reached.

**Open (owner decision):** whether a record should stop being retried after N failures, and who is
alerted. Today every record is retried, fairly, until it succeeds.

**Tests (red first):** a delete that never answers is counted as failed and the deletion still
returns; two concurrent sweeps delete each key once; after the oldest records fail, the next sweep
reaches a newer one (memory storage, and Postgres in the system test).

**Evidence (2026-10-14).**
- *Red before:* the hung delete never returned; two concurrent sweeps deleted keys twice; after
  the oldest records failed, the next sweep tried them again and never reached a newer one.
- *Green after:* 20 unit, memory and parity tests; Postgres system test 10/10 (the ordering test
  was written after the fix: the mutation below is what shows it can fail).
- *S3 client:* against a TCP server that never answers, `deleteObject` was still hanging after 40 s
  with only `requestTimeout` set (the SDK logs a warning); with `throwOnRequestTimeout` it rejects
  with `TimeoutError` after about 30 s (three attempts).
- *Mutations* (clean before and after, restored with `git checkout --`). All 5 killed:

  | # | Mutation | Tests failed |
  |---|---|---|
  | S1 | No time limit on an object delete | 3 |
  | S2 | Sweeps can overlap | 1 |
  | S3 | Memory storage ordered by request time only | 1 |
  | S4 | A failure doesn't record when it happened | 1 |
  | S5 | Postgres ordered by request time only | 1 (system test) |

### Review round 4 (2026-10-14): nothing survives the commit, and a deletion leaves a trace

_From the production-readiness audit (F5 sessions, F10). Not in this round: orphan rows from a
write in flight (F5 rows) and the mail-blob link (F6); see "Open" below._

**Problem.**
- Sessions are revoked *before* the transaction. A sign-in in that gap creates a session that
  outlives the account, and `attachSessionUser` (server/routes/httpContext.ts) looks the user up
  but never checks the result: a session whose user is gone still becomes the request's signed-in
  user, with the role defaulting to caregiver.
- A completed deletion leaves nothing: only failures are logged, and `objectsPending` is discarded.
  Nothing shows later that a request was honoured.

**Intended behaviour.**
1. Sessions are revoked again after the commit, so a sign-in that landed in the gap is gone too.
2. On the normal session path, a session whose user no longer exists is treated as signed out.
   The auth-service path is unchanged: it falls back to the token's claims when the user row is
   missing, which suggests a case I haven't traced, so it is not touched (VERIFICATION NOT RUN).
3. Each completed deletion logs one line, `account_deleted`, with the user id and the number of
   objects left to the sweeper. No child id, name, email or object key.

**Evidence (2026-10-14).**
- *Found while testing:* the database-backed session store refuses to create a session for a user
  who doesn't exist (the sessions table has a foreign key), and deleting the account's rows removes
  its sessions. So the orphan-session race exists only with the **Redis** store, which is what
  production uses and which creates a session without checking the user. The test stubs the store
  to return such a session.
- *Red before:* the second revoke didn't exist (1 test), the stubbed orphan session signed the
  request in (1), no deletion line was logged (1).
- *Green after:* 20 tests in the three files; 417 across `server/routes` and `server/security`;
  typecheck clean.
- *Mutations* (clean before and after, restored with `git checkout --`). All 5 killed: no revoke
  after the commit; a failing late revoke failing the deletion; the middleware accepting a missing
  user; no log line; a log line naming the email.
- *Not covered:* the auth-service session path (VERIFICATION NOT RUN, see above).

**Open (owner decision):** a durable record of deleted user ids. A log line can be rotated away; a
tombstone table would also let a restore from backup re-delete accounts it brings back (a
restore currently resurrects deleted accounts).

**Mail blobs, checked (2026-10-14).** The audit said the mail-blob deletion path never runs on real
data. That is right, and it is not a deletion defect: the only mail connection the app creates
(`server/mail/service.ts`) is one global "Mailgun test inbox" with `visibilityScope: "global"` and
no owner, so there is no user whose deletion could take its messages with it. It is the operator's
inbox. The deletion SQL for user-owned mail stays (it is correct, and tested), but covers no
production data today. What it leaves open is a governance question for F0.4: whether anything a
caregiver sends can land in that inbox, and for how long it is kept. The content of the inbox is
UNINSPECTED.

**Open (not in this round):** a write in flight during deletion can leave an orphan row in the 24
child-keyed tables that have no foreign key (found by the audit, reproduced); closing it needs
either foreign keys or a deletion lock that writes check.

**Tests (red first):** `deleteAccount.test.ts`: sessions are revoked once before and once after the
rows go; a request carrying a session for a deleted user is refused (`httpContext` test); the
route logs `account_deleted` with the pending count (`registerAuthRoutes` test).

### Consolidation (2026-10-14): VERIFY-2's table

VERIFY-2 (migration 074) adds `voice_enrollments`, one row per child. With both PRs in one branch the
system test's drift guard failed twice ("unclassified tables: voice_enrollments"; "every table with a
child_id column is deleted by child"). The table cascades from the child, so its rows would have gone
with the profile anyway; it is now listed with the other child-keyed tables so the list and the guard
agree.
