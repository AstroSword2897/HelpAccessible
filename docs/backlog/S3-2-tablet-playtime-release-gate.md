# S3-2: the child tablet offers Playtime (My World, Learn) only when Learn & Play is released

_Tier B (child-facing navigation), with the API exclusion check as the Step 3 exit criterion. Branch
`fix/s3-2-tablet-playtime-release-gate`, stacked on `fix/v1-4-talk-profile-load-failure`, since both
change `ChildTablet`'s visible modes. Plan: ACTIVE PLAN, Step 3 ("route, navigation and API gating";
exit criterion: "one excluded and one included feature verified end to end (UI, deep link, API)").
Decisions: D2 and amendment A-2: Playtime and Learn are hidden in V1._

**What PR #227 contains, and the merge order** (review, 2026-10-13). This branch is stacked, so
#227's diff against `main` includes three earlier tickets:
1. V1-3, core support words on Talk: PR #224 (`fix/v1-3-talk-core-words`);
2. VERIFY-6, no voice telemetry without consent: branch `fix/verify-6-voice-telemetry-consent`, no
   PR yet;
3. V1-4, Talk survives a failed profile load: branch `fix/v1-4-talk-profile-load-failure`, no PR
   yet;
4. this ticket.

Merge in that order. Once each of 1–3 merges, #227's diff shrinks to this ticket alone. Reviewing
#227 before then means reviewing all four; the per-ticket docs in `docs/backlog/` cover each.

## 1. Problem (found by running the exclusion journey, 2026-10-10)

With `ENABLE_LEARN_AND_PLAY=0` and `VITE_ENABLE_LEARN_AND_PLAY=0`:
- **The server is correct.** `/api/learn-and-play/*`, `/api/play-comm/*` and
  `/api/playtime/session/*` answer 404 `FEATURE_DISABLED`. The caregiver menu entry and the
  `/dashboard/learn-and-play` and `/play/*` routes are gated too (`DashboardLayout`,
  `LearnAndPlayGate`).
- **The child tablet is not.** `effectiveVisibleModes` in `ChildTablet.tsx` never looks at the
  flag, so the child still gets the **Playtime** tab. It opens My World: Train Station and Dino
  Dig, plus the Learn panel ("Learning Time!", prompts, Hint, Request a toy).
- With the flag off, that screen calls the disabled APIs and gets 404s (seen:
  `GET /api/learn-and-play/world-state`, plus the 404 console error that failed the journey).
- **`/play` leads straight in.** It redirects to `/child?mode=games`, which starts the tablet in
  "world" mode. Because the mode counts as visible, the panel stays and the 404s repeat.

So a V1 build (flag off) would still show the excluded feature to children, in a broken state.

## 2. Intended behaviour

- **Playtime is a visible mode only when `isLearnAndPlayUiEnabled()`.** With it off, the tablet
  shows Talk alone: no Playtime tab, and a `?mode=world` or `?mode=games` link lands on Talk.
- **A hidden mode is never mounted.** The tablet already corrects the active mode to Talk as soon
  as it renders, before the profile loads, so `?mode=world`, `?mode=games` and `?mode=prompts` land
  on Talk and My World never mounts or fetches. A test counts mounts to keep it that way.
  (An earlier draft added a second guard on the panel. A mutation check showed it was dead code, so
  it was dropped.)
- **Flag on:** unchanged.
- **Talk is never affected.**

**Behaviour change to note:** a production build with the flag off (the default) no longer shows a
Playtime tab. Before, it showed a degraded one. That's the V1 decision (D2), not a side effect.

## 3. Governance

- `docs/v1_intel` §13 (Playtime: Disabled in V1.0), §14.3 (no accidental exposure), §14.4 (no
  client-only security: the server gating is unchanged and stays authoritative).
- Review rule 1: Talk stays reachable. Rule 2: Playtime stays behaviour-blind (untouched).

## 4. Responsibilities

| Unit | Responsibility |
|---|---|
| `client/src/pages/child/ChildTablet.tsx` | `effectiveVisibleModes` includes "world" only when the flag is on |
| `test/synthetics` `assert_v1_exclusions` + `release_v1_exclusions.yaml` | The exit criterion: API, deep link and tablet checks with Learn & Play off; Talk works. Blocked, not failed, when Learn & Play is on |

## 5. Tests (red first)

- **Tablet, flag off:**
  - no Playtime tab;
  - `?mode=world` and `?mode=games` land on Talk;
  - **no request to any `/api/learn-and-play`, `/api/play-comm` or `/api/playtime` path** during the
    session (the leak);
  - a Talk tap still works.
- **Tablet, flag on:** the Playtime tab is there and opens My World (the existing functional tests
  cover this unchanged).
- **Journey** against a real server and browser with both flags `0`: the API 404s (three paths),
  the gated deep link `/play/routine` shows "Learn & Play is not available", `/play` lands on a
  tablet with no Playtime tab, a Talk tap is saved, and there are no console errors.

## 6. Evidence (2026-10-10)

**Found by:** the V1 exclusion journey (real server, browser, both flags `0`). Its API checks passed
(three paths, 404 `FEATURE_DISABLED`), then it landed on a tablet that still offered Playtime and
logged a browser 404 on `GET /api/learn-and-play/world-state`.

**Red before the fix** (`ChildTablet.releaseGate.test.tsx`, flag mocked off): 4 of 6 failed: the
Playtime tab was present, and `?mode=world|games|prompts` didn't land on Talk.

**Green after:** the tablet shows Talk alone; the three `?mode=` links land on Talk, with no request
to `/api/learn-and-play`, `/api/play-comm` or `/api/playtime`; a Talk tap still logs; with the flag
on the Playtime tab is offered. `ChildTablet.releaseGate.mount.test.tsx` counts mounts of the My
World panel: 0 with the flag off from `?mode=games`.

**Real browser journey** (`release.v1_exclusions`, throwaway server on :3110, database dropped
after; local merge with SYN-1 #197 for the console-error rules):
- both flags `0`: **passed**, with `caregiver.tablet_talk` (2/2): API 404s, `/play/routine` shows
  "Learn & Play is not available", `/play` lands on a tablet with no Playtime tab, a Talk tap is
  saved, no console errors;
- both flags `1`: the journey reports **BLOCKED** ("Learn & Play is on in this environment"). The
  Playwright run exits non-zero, like the other `untestable` journeys, so a full-catalog run with
  Learn & Play on should exclude it (`--grep-invert release.v1_exclusions`).

**Mutation checks** (isolated worktree, clean tree before and after at `57cb62e`; restored with
`git checkout --`):

| # | Mutation | Result |
|---|---|---|
| T1 | The tab ignores the flag | killed (5 tests) |
| T3 | The flag is inverted | killed (7 tests) |
| T2 | An extra guard so the panel renders only for a visible mode | **survived**, so the guard was dead code (the tablet already corrects the mode before the panel can mount). Dropped; §2 corrected. |

**Runs:**
- `tsc`: clean. Client plus synthetics unit tests: 100 files, 431 tests.
- Local CI mirror (`ci.yml`): 23/23 at `57cb62e`.
- Extra jobs: 10/10, with Semgrep 0 findings.

**Behaviour change for deployments:** a production build with the flag off (the default) no longer
offers Playtime to the child. That's decision D2, but anyone running the household beta against a
production build should know.
