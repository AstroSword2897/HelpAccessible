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

**Order and failure.**
1. Look up the user's children.
2. Delete stored objects first (voice samples, mail blobs). If any fails, **stop with a 500 and
   change nothing in the database**, so the account still exists and the caregiver can retry. An
   orphaned blob is the worse failure, so it's never produced.
3. Delete all rows in **one transaction**, children's data first, then the user. All or nothing.
4. The operation is idempotent: a retry after a failure converges.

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
| `server/accountDeletion/deleteAccount.ts` (new) | Orchestrates: children lookup, objects first, then the storage call; typed errors |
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
- **Objects first:** an object-store failure leaves the database untouched and answers 500; a retry
  succeeds.
- **Route tests:** wrong password, no session, child mode (refused), a therapist account, the
  `AAC_VIA_SERVICE` refusal, the cookie cleared.
- **Memory storage parity:** the same assertions against `MemoryStorage`.
- **Client:** the button stays disabled until the password and `DELETE` are entered; local queues
  are cleared after success; a failed request leaves the form usable.

**Mutations to check:** one table dropped from the list; the transaction removed; objects deleted
after the database; the password check removed; the child-mode refusal removed.

## 7. Evidence

_Filled in after implementation._
