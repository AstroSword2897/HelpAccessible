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

## 6. Evidence

_Filled in after implementation._
