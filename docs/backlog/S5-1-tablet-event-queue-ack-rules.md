# S5-1: the tablet event queue keeps every Talk tap until the server accepts it, and never leaves Talk

_Tier A (record integrity: a child's communication history; communication availability). Branch
`fix/s5-1-tablet-queue-ack-rules` from `origin/main` @ `a6e4ce5`. Plan: ACTIVE PLAN, Step 5
(acknowledgement rules, written before code). Talk taps already have a durable server key
(`client_event_id`, unique since migration 034), so retries are idempotent._

## 1. Problem (code reading, 2026-10-10; red tests in §5)

`client/src/hooks/use-tablet-events.ts` stores every Talk tap, mode change and support request in
localStorage, and every 2 s sends up to 25 of them to `POST /api/tablet/events`.

1. **An expired session sends the child to the login page.** The flush calls `apiFetch` with
   `on401: "redirect"`. When the session ends while a child is using Talk, the next background flush
   (within 2 s) sets `window.location.href = "/login"`, and Talk is gone. That breaks review rule 1.
2. **One bad event blocks every later tap.** The server validates the whole batch and answers 400
   if any event is invalid (`registerSessionTabletRoutes.ts`), storing nothing. The client retries
   the same batch until it has failed 8 times, then stops syncing (`syncPaused`) until the browser
   fires `online`. Every tap after that point stays on the device.
3. **A flaky server stops sync too.** After 8 consecutive failures of any kind (a 5xx, a timeout)
   sync pauses the same way. A device that's online throughout never resumes.
4. **Taps are dropped silently.** The queue keeps at most 300 events (`writeQueue` slices to
   `MAX_QUEUE`). Beyond that the oldest taps vanish with no count or trace.
5. **Nothing is visible.** `syncPaused` isn't read anywhere, so nobody knows sync has stopped.

## 2. Intended behaviour (acknowledgement rules)

| Server answer | Meaning | What the queue does |
|---|---|---|
| 2xx | Stored, or already stored (deduped by `client_event_id`) | Remove the sent events |
| 401 / 403 | Session expired or device locked to another child | **Keep everything, pause sync, never navigate.** Resume when the page becomes visible again, the network comes back, or the app reloads (sign-in) |
| 400 / 404 / 409 / 413 / 422 for **one** event | That event will never be accepted (invalid, or its child is gone) | Move it to the **failed store** (counted, kept on the device with the status), remove it from the queue |
| The same for a **batch** | One or more events are bad, but we don't know which | Send the batch's events **one at a time**: good ones are stored, bad ones go to the failed store |
| Network error, 408, 410, 429, 5xx | Temporary | Keep, retry with backoff (2 s doubling to 60 s), reset on success. Never stop for good |

- **Capacity:** the queue holds up to 2000 events. Overflow moves the oldest events to the failed
  store with reason `overflow`, so nothing disappears uncounted. The failed store keeps the newest
  500 entries and a running total.
- **First in, first out:** each delivery sends the oldest 25 taps, oldest first. The queue is
  stored newest first (devices already hold it that way), so delivery reads it from the end. An
  old tap is never starved by new ones, and it's sent before capacity could evict it. (Review of
  PR #229: delivery took the newest 25.)
- **Single flight:** one delivery at a time per tablet (already the case). Duplicate delivery
  from two tabs is harmless: the server dedupes on `client_event_id`.
- **Visible state:** the hook exposes `pausedForAuth`, `failedCount` and `queuedCount`. Caregiver
  diagnostics can show them; the child's Talk screen is never interrupted.

## 3. Governance

- `.claude/review-rules.md` rule 1 (Talk always reachable).
- Plan Step 5 acknowledgement rules: only a documented success acknowledges; 404 is never success;
  records are never silently deleted.

## 4. Responsibilities

| Unit | Responsibility |
|---|---|
| `client/src/lib/tabletEventDelivery.ts` (new) | Pure rules: `classifyIngestStatus`, `deliverPending` (batch, then one at a time on rejection), queue capacity and the failed store, backoff |
| `client/src/hooks/use-tablet-events.ts` | Storage, timers and triggers; uses the module; `on401: "throw"`; exposes the visible state |

## 5. Tests (red first)

- **Hook with MSW:**
  - a 401 from ingest leaves the page where it is and keeps the queue; sync resumes when the page
    becomes visible and the server accepts;
  - a batch with one invalid event: the valid events are stored, the invalid one is in the failed
    store, and later taps go through;
  - after 10 consecutive 500s, a later success still delivers (no permanent pause).
- **Pure module:**
  - the status table above, row by row;
  - overflow moves the oldest events to the failed store with a count;
  - backoff doubles to 60 s and resets on success.

## 6. Evidence (2026-10-10)

**Status:** Confirmed defects (1–5), fixed.

**Red before the fix:**
- the hook test for an expired session recorded `["/login"]` as an attempted navigation: the
  tablet would have left Talk;
- the one-bad-event test delivered nothing (`[]`);
- the repeated-500 test never delivered.

To make navigation observable, the test stubs `location` and records any assignment to `href`. jsdom
doesn't navigate, so a pathname check couldn't fail.

**Green after:**
- the pure rules (22 tests): the status table row by row, isolation of a rejected event, stop on
  auth or a temporary error, partial progress kept, capacity and overflow, failed-store counting,
  backoff;
- the hook (4 tests): no navigation on 401, with the queue kept, `pausedForAuth` set and delivery
  resuming on visibility; one invalid event to the failed store while the others and later taps are
  delivered; delivery after 10 consecutive 500s; overflow past 2000 counted as `overflow`, the
  oldest first.

**Mutation checks** (isolated worktree, clean tree before and after at `0540683`; restored with
`git checkout --`). All 7 killed:

| # | Mutation | Killed by |
|---|---|---|
| Q1 | `on401: "redirect"` again | hook test |
| Q2 | No one-at-a-time isolation | 3 tests |
| Q3 | 401/403 treated as temporary | 5 tests |
| Q4 | A temporary error pauses for good | hook test |
| Q5 | Overflow dropped silently | hook test |
| Q6 | 404 retried instead of rejected | rules test |
| Q7 | Rejected events not recorded | hook test |

**Real browser** (with S5-2 and SYN-1 merged locally, Learn & Play off, throwaway server and
database): `caregiver.tablet_talk_offline` passed. Offline taps were queued, then delivered after
reconnecting, and read back from `/api/tablet/events`.

**Runs:**
- `tsc`: clean; ESLint: clean (a stale `eslint-disable` removed).
- Local CI mirror (`ci.yml`): 23/23 at `0540683` (333 files, 4602 unit tests with Postgres).
- Extra jobs: 10/10, with Semgrep 0 findings.

**Not in this ticket:** a caregiver-facing view of `failedCount` and `pausedForAuth` (they're
exposed by the hook; diagnostics UI is a follow-up); the Learn & Play trial outbox (VERIFY-5, its
own ticket); session-log durability (S5-2 §2).

## 7. Review round 2 (2026-10-14): a queued tap belongs to the child it was recorded for

_Tier A (child data integrity). Found by the production-readiness audit (F1) and reproduced there
with a hook test._

**Problem.** The queue was one `localStorage` list for the whole device, and its events carried no
child: each batch was sent with the child open *at send time* (`send` used the hook's current
`childId`). Taps recorded offline for one child were filed under a sibling once the tablet switched
child, or under another family's child after a different caregiver signed in on a shared iPad (the
server accepts them, because the new session owns the new child). Separately, `enqueue` was memoised
on `[enabled]` only, so switching straight from child A to child B kept writing B's taps into A's
queue.

**Intended behaviour.**
1. **One queue per child**, stored under `auxel_tablet_event_queue_v2:<childId>`. The hook for a
   child reads, writes and sends only that child's queue, with that child's id. A tap is never sent
   under any other child. Another account on the same device can't open the first family's
   children, so their taps are never sent under the new session either.
2. **Switching child** re-binds `enqueue`, the counts and the flush to the new child immediately.
3. **The old device-wide queue** (`auxel_tablet_event_queue_v1`) has no owner, so it is never sent:
   its events move to the failed store with status `"unattributed"`, counted, and the old key is
   removed. On a single-child device these are taps the old version hadn't delivered yet (the
   queue drains every 2 s online), so the loss is small and visible in the failed count.
4. Unchanged: the acknowledgement rules (§2), oldest first, capacity and the failed store.

**Open (owner decision):** whether signing out should clear the signed-out account's queues. Clearing
protects the child's words on a shared device; keeping them delivers them when that caregiver signs
in again. Today they are kept.

**Tests (red first),** `use-tablet-events.owner.test.tsx`:
- a tap queued offline for child 1 is not sent when the tablet switches to child 2; child 2's taps go
  with child 2's id; back on child 1, child 1's tap goes with child 1's id;
- switching straight from child 1 to child 2 queues new taps under child 2;
- events in the old device-wide queue are never sent; they are counted as failed (`unattributed`)
  and the old key is removed.

Existing tests in `use-tablet-events.ackRules.test.tsx` read the queue through the new per-child key
(the storage format changed; their assertions didn't).

**Evidence (2026-10-14).**
- *Red before:* both new tests failed. Child 1's offline tap went out under child 2, and the old
  queue's tap went out under whichever child was open.
- *Green after:* 2/2 new; 102/102 across `client/src/hooks` and `client/src/pages/child`; typecheck
  and ESLint clean.
- *Mutations* (this worktree, clean before and after, restored with `git checkout --`). All 4 killed:

  | # | Mutation | Tests failed |
  |---|---|---|
  | M1 | One shared queue again | 5 |
  | M2 | `enqueue` not re-bound when the child changes | 1 |
  | M3 | Old device-wide queue not retired | 1 |
  | M4 | Old queue counted but not removed | 1 |

**Consolidation (2026-10-14).** Putting #229 together with #231 and the V1-3 work exposed three
readers of the old shared key that no single PR could see: the S5-2 and V1-3 ChildTablet tests, and
the synthetic journey `use_talk_offline_then_sync` (which would have counted zero queued taps
without failing, or never seen them). All three now read the per-child key
(`auxel_tablet_event_queue_v2:<childId>`; the synthetic sums every child's queue on the device).
