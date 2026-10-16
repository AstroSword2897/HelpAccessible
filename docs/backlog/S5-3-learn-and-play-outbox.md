# S5-3: the Learn & Play trial outbox delivers, acknowledges and quarantines (VERIFY-5)

_Tier A (record integrity). Dev line only: Learn & Play is off in V1 (D2). Branch
`fix/s5-3-lap-outbox-ack-and-quarantine`, stacked on `fix/s5-1-tablet-queue-ack-rules` to reuse its
acknowledgement rules. Plan: ACTIVE PLAN, Step 5 ("apply the same rules to the Learn & Play outbox
(VERIFY-5) ... historical routine-generated trials are quarantined, not replayed and not deleted")._

## 1. Problem (verified 2026-10-10; red test `__verify_outbox` in the verification worktree)

`client/src/lib/learn-and-play/offlineQueue.ts` (IndexedDB `lap_trial_outbox`):
- **A delivered trial is never removed.** `enqueueTrial` stores every trial, then posts it; nothing
  deletes it afterwards, so the outbox grows forever.
- **`replayOutbox` has no caller**, so trials that failed to post are never sent again.
- **404 counts as success** (`postTrial`: `!res.ok && res.status !== 404`). The server answers 404
  when Learn & Play is disabled or the profile is gone, and the trial is treated as delivered.
- Any other failure leaves the trial queued, with no retry, no count and no limit.
- **Historical routine trials.** Devices that completed a routine before V1-2 still hold fabricated
  `correct: true`, `INDEPENDENT` trials, marked with `routineSessionId`. A naive replay would send
  them all.

## 2. Intended behaviour (the S5-1 rules, applied to trials)

| Server answer | What the outbox does |
|---|---|
| 2xx | Delete the trial from the outbox |
| 400 / 404 / 409 / 413 / 422 | Move it to the `failed` store (with the status), counted; never resent |
| 401 / 403 | Keep it; stop this replay; resume on the next trigger |
| Network error, 408, 410, 429, 5xx | Keep it; stop this replay; retry on the next trigger |

- **Replay triggers:** app start (when the Learn & Play UI is on), `online`, and the page becoming
  visible. One replay at a time (single flight).
- **Quarantine:** any trial with a `routineSessionId`, already queued or newly enqueued, goes to the
  `quarantine` store. **It's never posted, never deleted.** What to do with these records (count,
  export or discard) is a separate owner decision.
- **Upgrade:** IndexedDB version 2 adds the `failed` and `quarantine` stores. Existing queued trials
  stay where they are, and the next replay sorts them.

**Unchanged:** the `enqueueTrial` API and its idempotency on `trialId`; the server.

**Known limit (recorded):** the server keeps trials in an in-memory map (`trialById`; F-04, R18
deferred). A replay after a server restart can't be deduped against trials that were lost. That's
acceptable only because Learn & Play is off in V1; R18 must land before Learn & Play ships.

## 3. Governance

Plan Step 5 acknowledgement rules; V1-2 (routine completion is not skill evidence); historical
data is never silently rewritten or deleted.

## 4. Responsibilities

| Unit | Responsibility |
|---|---|
| `client/src/lib/learn-and-play/offlineQueue.ts` | Stores (`trials`, `failed`, `quarantine`); `enqueueTrial`; `replayOutbox` (single flight, rules); `outboxCounts` |
| `client/src/lib/learn-and-play/useTrialOutboxReplay.ts` (new) | Replays on start, `online` and visibility |
| `client/src/App.tsx` | Mounts the replay only when the Learn & Play UI is on |

## 5. Tests (red first; real IndexedDB semantics via `fake-indexeddb`)

- A delivered trial leaves the outbox.
- A trial that failed offline is resent by `replayOutbox` and then removed.
- 404 and 400 go to the failed store, counted, and aren't resent.
- 401 keeps the trial, and the replay stops early.
- A queued routine trial (`routineSessionId`) is moved to quarantine and **never posted**; a new
  routine trial is quarantined at enqueue.
- Two concurrent replays post each trial once.
- Triggers: `online` and visibility call the replay; nothing is mounted with the Learn & Play UI off.

## 6. Evidence (recorded 2026-10-14)

- *Tests:* 15/15 across `offlineQueue.ackRules.test.ts` (S5-3 rules), `offlineQueue.test.ts` (the
  four tests from before, unchanged in intent, now on `fake-indexeddb` instead of a hand-written
  mock) and `useTrialOutboxReplay.test.tsx`.
- *Mutations* (a temporary worktree at this branch's head, `git status` clean before and after,
  each restored with `git checkout --`, worktree removed afterwards). All 10 killed:

  | # | Mutation | Tests failed |
  |---|---|---|
  | D1 | 400/404 acknowledged as delivered | 2 |
  | D2 | Replay posts routine trials | 1 |
  | D3 | Enqueue posts routine trials | 1 |
  | D4 | No single flight | 1 |
  | D5 | Replay keeps going after a 401 | 1 |
  | D6 | Remembered delivered ids unbounded | 1 |
  | D7 | Duplicate check ignores delivered ids | 2 |
  | D8 | A failed trial also stays pending | 3 |
  | D9 | No replay when the network comes back | 1 |
  | D10 | Replay runs with the Learn & Play UI off | 1 |

- *Known gap, found in review (not fixed):* single flight covers replays only. `enqueueTrial`
  delivers on its own, so a trial enqueued while a replay runs can be posted by both, and two
  concurrent enqueues of one `trialId` can both pass the duplicate check (it and the write are
  separate transactions). The server's duplicate check is the in-memory `trialById` (F-04), so a
  double post can count twice across a restart. Low impact while Learn & Play is off in V1; the
  real fix is durable server idempotency (R18), which must land before Learn & Play ships.
- *Without IndexedDB* (some private-browsing modes), a trial is posted once and its result
  ignored: nothing can be queued there. Unchanged from before; recorded.
