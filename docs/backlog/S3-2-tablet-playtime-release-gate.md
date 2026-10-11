# S3-2: the child tablet offers Playtime (My World, Learn) only when Learn & Play is released

_Tier B (child-facing navigation), with the API exclusion check as the Step 3 exit criterion. Branch
`fix/s3-2-tablet-playtime-release-gate`, stacked on `fix/v1-4-talk-profile-load-failure`, since both
change `ChildTablet`'s visible modes. Plan: ACTIVE PLAN, Step 3 ("route, navigation and API gating";
exit criterion: "one excluded and one included feature verified end to end (UI, deep link, API)").
Decisions: D2 and amendment A-2: Playtime and Learn are hidden in V1._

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
- **A deep link bypasses even a hidden tab.** `/child?mode=games`, which `/play` redirects to,
  starts the tablet in "world" mode. The panel mounts for the first render, and the existing
  "active mode must be visible" effect only corrects it afterwards. The panel's fetches have
  already started by then.

So a V1 build (flag off) would still show the excluded feature to children, in a broken state.

## 2. Intended behaviour

- **Playtime is a visible mode only when `isLearnAndPlayUiEnabled()`.** With it off, the tablet
  shows Talk alone: no Playtime tab, and a `?mode=world` or `?mode=games` link lands on Talk.
- **The My World panel renders only when "world" is a visible mode**, so it never mounts, and
  never fetches, for a mode that's hidden. That covers the deep link, the screen-time lock (V1-1)
  and the failed profile load (V1-4) as well as the flag.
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
| `client/src/pages/child/ChildTablet.tsx` | `effectiveVisibleModes` includes "world" only when the flag is on; the world panel renders only for a visible mode |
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

## 6. Evidence

_Filled in after implementation._
