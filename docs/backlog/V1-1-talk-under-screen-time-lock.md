# V1-1: Talk stays available under a screen-time lock

_Status: implemented and tested locally; not committed (awaiting authorization). Branch `fix/v1-talk-under-screen-time-lock` (from `origin/main` @ `a6e4ce5`)._

## 1. Problem

When a caregiver's screen-time limit is reached (`daily_limit`) or the tablet is outside the
allowed window (`outside_window`), `ChildTablet` returns `ScreenTimeLockedScreen` **instead of**
the tablet (`client/src/pages/child/ChildTablet.tsx:834-847` on `a6e4ce5`). That screen shows a
title, a sentence and a "Caregiver unlock" button. The child has no Talk board until a caregiver
enters the PIN.

This contradicts:

- **Product direction, job 1 (Communicate):** "Communication must remain accessible during
  screen-time locks, quiet time, routine interruptions, and other restricted states."
- **`.claude/review-rules.md` hard rule 1 (blocker):** "No change may hide, delay or gate Talk
  … This includes screen-time locks, Quiet time, Playtime and Core Access."
- **V1 principle 1:** "No analytics or recommendation workflow should block communication."

Found in the V1 alignment review (2026-10-09), Principle 1.

## 2. Intended behaviour

| Situation | Child sees | Child can do |
|---|---|---|
| Not locked (`locked: false`) | Unchanged: Talk tab, Playtime tab (when otherwise visible), no lock banner | Unchanged |
| Locked, either reason | The Talk board, a lock banner above it, **no Playtime tab** | Tap tiles; speech plays; the tap is logged exactly as when unlocked. Break/Stop header buttons behave as before |
| Locked, URL asks for `?mode=world` | Talk, not My World | Same as above |
| Locked, caregiver taps "Caregiver unlock" | The PIN pad inside the banner; the board stays on screen | — |
| PIN verified | "Exit to Home" and "+15 more minutes" | — |
| +15 granted | Banner disappears; Playtime tab returns (status cache refresh, unchanged mechanism) | — |
| Status request fails | Same as not locked (unchanged: `screenTimeStatus` is `undefined`, so no lock) | Talk works |

**Banner copy** (neutral, rule 6 compliant, says what is still available):

| Reason | Title | Body |
|---|---|---|
| `daily_limit` | Playtime is done for today | Talk is still here. |
| `outside_window` | Playtime is resting right now | Talk is still here. |

The banner is a labelled region (`aria-label="Screen time"`) and its title sits in a polite live
region, so a screen reader announces the change when a lock starts mid-session.

**What the lock still restricts:** the Playtime tab (My World: games, lessons, play-comm) and any
`?mode=world` deep link. Nothing else changes.

### Not changed (deliberately)

- **Server:** no screen-time check exists on communication routes today
  (`/api/session-logs`, `/api/tablet/events`, TTS). None is added.
- **Usage counting:** the per-minute `useScreenTimeTick` effect already ran while the lock screen
  was shown (it is declared above the early return), so minutes keep being counted as before.
- **Unlock flow:** PIN verification, the exit path (`exitChildMode(pin)`) and the +15 grant are
  unchanged; only where they render moves.
- **Lock decision:** `computeScreenTimeStatus` (`shared/parentalControls.ts`) is unchanged.

## 3. Governance

- **Rule 1 (blocker):** this change removes an existing violation. Talk is never hidden by the lock.
- **Rule 6 (banned copy):** new copy uses none of the banned words; the AUX-128 scan covers it.
- **Rule 2 (Playtime behavior-blind):** no Playtime code is touched.
- **Safety:** no crisis or safety path is touched. `child_safety_signal` tiles on the Talk board
  become reachable during a lock, where previously they were not.
- **Scope:** client only, two source files. No migration, no API change, no flag.

**Decisions (recorded 2026-10-09):**

- D-1. **Decided:** the usage counter keeps measuring all tablet time, Talk included (no
  accounting change). The caregiver screen-time setting now says so: "Talk always stays
  available, even when a limit is reached."
- D-2. **Provisionally approved:** the banner wording above. It's reviewed again in the
  accessibility pass (F0.5).

### Also in this change

- `test/synthetics/actions/index.ts` `assert_screen_time_locked_and_grant`:
  - expects the banner (`region "Screen time"`, "Playtime is done for today") instead of the
    removed "All done for today!" heading;
  - checks the Playtime tab is absent;
  - taps a Talk tile while locked and waits for the `POST /api/session-logs` 201;
  - then unlocks with the PIN and "+15 more minutes" as before.
- `test/synthetics/catalog/screen_time.yaml`: the goal text matches the new behaviour.
- `client/src/pages/dashboard/Configuration.tsx`: one line of caregiver copy under "Limit screen
  time".

## 4. Responsibilities

| Unit | Responsibility after this change |
|---|---|
| `ChildTablet` (`client/src/pages/child/ChildTablet.tsx`) | Reads the screen-time status. When locked, limits the visible tablet modes to Talk only (so the existing "active mode must be visible" effect moves the child to Talk and ignores `?mode=world`) and renders the lock banner above the main panel. Never replaces the tablet with a lock screen |
| `ScreenTimeLockedScreen` (`client/src/pages/child/tablet/ScreenTimeLockedScreen.tsx`) | Renders the lock **banner**: reason copy, "Caregiver unlock", PIN pad, then exit / +15. Owns no tablet mode and never hides siblings. Name kept to avoid deleting or renaming a tracked file |
| `useScreenTimeStatus` / `useScreenTimeTick` / `useGrantExtraScreenTime` | Unchanged |
| Server parental-controls routes | Unchanged |

## 5. Tests (written before the fix, shown failing on `a6e4ce5`)

`client/src/pages/child/ChildTablet.screenTimeLock.test.tsx`:

1. Locked (`daily_limit`): the "help me please" tile is visible; tapping it speaks the phrase and
   POSTs a `communication` session log for child 1; the banner shows the `daily_limit` copy and
   "Caregiver unlock"; no Playtime tab.
2. Locked (`outside_window`) with `?mode=world`: Talk is shown, My World is not; banner shows the
   `outside_window` copy.
3. Locked, "Caregiver unlock": the PIN pad appears and the Talk tile is still on screen.
4. Not locked: Playtime tab present, no banner (guards against hiding Playtime permanently).
5. Status request returns 500: Talk shown, no banner (failure state stays open for Talk).

## 6. Evidence (2026-10-09, local)

| Check | Result |
|---|---|
| New tests on `a6e4ce5` (before the fix) | **3 failed, 2 passed.** The three locked cases fail: the tablet renders only "All done for today!" and "Caregiver unlock". The two unlocked controls pass |
| New tests after the fix | **5 passed** |
| Mutation: drop the lock guard so Playtime stays visible while locked | **2 failed** (daily limit; outside window with `?mode=world`), then restored |
| `npm run check` (tsc) | exit 0 |
| `npm run check:banned-copy` | OK (no new violations; the 4 known ones awaiting DR-19/DR-20 are unchanged) |
| ESLint on the changed files | `ChildTablet.tsx`: 3 errors and 2 warnings, identical before and after (pre-existing `{}` types and hook deps, not on changed lines). New and changed files otherwise clean |
| Full unit suite (`npx vitest run`) | 323 files passed, 3 skipped; 4,521 tests passed, 11 skipped |

**Every route into Playtime checks visible modes.** The Playtime tab renders only when `world` is
visible; `requestModeSwitch` returns early for a mode that isn't visible; the `?mode=` effect does
the same; and the "active mode must be visible" effect moves an open My World back to Talk when a
lock starts mid-session.

**Not verified yet:**

- On a real tablet screen: whether the banner plus the PIN pad leave enough room for the board.
  The root is `h-screen overflow-hidden`, so a tall PIN pad shrinks `main`. The tests prove the
  tile is in the DOM and clickable, not that it's fully visible at tablet size.
- Screen-reader announcement of the banner on a device.
### Synthetic journey (2026-10-09, local, throwaway instance on :3110)

**`caregiver.screen_time`, after the update: every action step passed.**
- the banner showed;
- the Playtime tab was absent;
- the tile tap logged (201);
- PIN unlock and +15 worked.

The verdict was **FAIL on the console layer only**: two 401s (`GET /api/auth/me`,
`GET /api/child-profile` before login) and two 403s (`POST /api/voice-analytics/event` on the
tile tap).

**Control run:** the unlocked `caregiver.tablet_talk` journey in the same worktree shows the
**same four console errors**, so they already exist on `a6e4ce5` and aren't caused by this
change.
- The 401s are the known console-allowlist drift fixed on `test/synthetics-local-drift` (SYN-1),
  which isn't merged.
- The 403 on voice-analytics events from child mode is a separate, pre-existing finding.
