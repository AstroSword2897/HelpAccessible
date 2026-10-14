# S5-2: Talk never waits on the network

_Tier A (communication availability). Branch `fix/s5-2-talk-never-waits-on-network`, stacked on
`fix/s3-2-tablet-playtime-release-gate`, since the whole tablet stack changes `ChildTablet.tsx`. Plan:
ACTIVE PLAN, Step 5 ("no communication action ever depends on ... the network"; offline criterion 2:
"the Talk interface is usable offline")._

## 1. Problem (code reading, 2026-10-10; red tests in §5)

- `ChildTablet.tsx`: `const isBusy = isLogging || isApplyingAdaptive`. Those are the pending states
  of the session-log request and the adaptive-event request that every Talk tap makes. `isBusy` is
  passed to the Talk panel, and **every tile, the six support words and the message bar are disabled
  while either request is pending.**
- The session-log request is a plain `fetch` with no timeout (`use-session-logs.ts`). Fully offline it
  fails fast. **On a stalled connection** (weak signal, a captive portal, a server that accepts
  connections but doesn't answer) it can hang for minutes, and **Talk can't be used the whole time.**
- When the log request fails, the child sees a red toast: "Unable to save progress — Check the server
  connection and try again." It's meaningless to a child, and wrong: the tap was spoken, and S5-1's
  queue keeps the tablet event (`communication_tap`) until the server accepts it.

## 2. Intended behaviour

- **Talk is never disabled by a pending request.** Tiles, the six support words and the message bar
  stay usable whatever the network is doing.
  - Double taps are still prevented by the existing per-tile cooldown (`BOARD_TAP_COOLDOWN_MS`),
    which now covers the support words too.
- **A failed session-log write from Talk is quiet.** No toast to the child. The tap was spoken, and
  the tablet event is queued (S5-1). Failures are counted for diagnostics.
- **Unchanged:**
  - Learn lessons (answers are sequential and keep their busy state and message);
  - the Playtime header buttons;
  - calm-mode exit;
  - the avatar picker;
  - crisis escalation, which already never waits on TTS or telemetry.

**Deliberately unchanged: the crisis safety tile.** Its speech still waits for the crisis request
(`/api/crisis/child-signal`). On a stalled network, a child's "not safe" is signalled but not spoken
until the server answers. An existing contract test pins that order ("crisis-before-TTS"), and
decision D3 keeps the Crisis Engine unchanged. **Open safety decision:** speak in parallel with the
signal (the signal still starts first), or keep the current order.

**Not in this ticket (recorded):** session logs are written once, with no retry. Offline, a tap's
activity-history entry is lost, though its tablet event isn't. Making session logs durable needs a
client idempotency key on `session_logs` (a migration, an API change, and a queue like S5-1). Owner
decision: do it, or derive Talk's activity history from tablet events.

## 3. Governance

Review rule 1 (Talk always reachable); plan Step 5 offline criteria 2 and 4.

## 4. Responsibilities

| Unit | Responsibility |
|---|---|
| `client/src/pages/child/ChildTablet.tsx` | Talk isn't disabled by pending requests; a cooldown on support words; quiet log failures for Talk |

## 5. Tests (red first)

- **Session-log request that never answers:** after one tile tap, a different tile and a support word
  can still be tapped and are spoken.
- **Session-log request that fails:** after a Talk tap, no "Unable to save progress" message; the
  tap's `communication_tap` is in the tablet queue.
- **The same support word twice within the cooldown** is spoken once.

## 6. Evidence (2026-10-10)

**Status:** Confirmed defects, fixed. The red run found a worse problem than the doc first
described: **"No" was never spoken.** The communication words and board tiles awaited the
session-log request before speaking, so on a stalled network the child's voice waited for a server
write.

**Red before the fix** (`ChildTablet.talkNeverWaits.test.tsx`), all 3 failed:
- with a session-log request that never answers, "No" was never spoken (`expected [] to include
  'No'`);
- with a failing one, the child got "Unable to save progress";
- a double tap couldn't be measured (no speech at all).

**Green after:** 3/3, and all tablet tests pass (16 files, 72 tests), including the unchanged
crisis contract test ("crisis-before-TTS").

**Mutation checks** (isolated worktree, clean tree before and after at `c7f8263`). All 4 killed:

| # | Mutation | Killed by |
|---|---|---|
| M1 | Talk disabled while a request is pending | hanging-request test |
| M2 | Log awaited before speech | 3 tests |
| M3 | No cooldown on support words | double-tap test |
| M4 | Log failure not quiet | failed-log test |

**Real browser** (local merge with S5-1 and SYN-1, Learn & Play off, throwaway server and
database): `caregiver.tablet_talk_offline`, `caregiver.tablet_talk` and
`caregiver.tablet_talk_support_words` 3/3:
- offline, "No" and "All done" stayed usable with no error shown;
- the taps waited on the device;
- after reconnecting the queue drained and the server returned both taps from
  `/api/tablet/events`.

**Runs:**
- `tsc`: clean.
- Local CI mirror (`ci.yml`): 23/23 at `01474e3` (334 files, 4562 unit tests with Postgres).
- Extra jobs: 10/10, with Semgrep 0 findings.

**Open (§2):** the crisis safety tile's speech order (safety decision, D3); session-log
durability offline (owner decision).
