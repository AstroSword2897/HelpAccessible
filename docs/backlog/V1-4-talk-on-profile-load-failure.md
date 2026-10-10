# V1-4: Talk stays available when the child's profile fails to load

_Tier B (communication availability). Branch `fix/v1-4-talk-profile-load-failure`, stacked on
`fix/verify-6-voice-telemetry-consent`, since all three change `ChildTablet.tsx`. Plan: ACTIVE PLAN,
Step 2 ("Talk survives a failed profile load")._

## 1. Problem (traced 2026-10-10)

- `ChildTablet` blocks the whole tablet on the profile query.
  - `useChildProfile` throws on any non-2xx other than 401/404.
  - The app's queries run with `retry: false` (`client/src/lib/queryClient.ts`).
  - So one 500, timeout or dropped connection on `GET /api/child-profile` leaves `profile`
    undefined.
- The tablet then renders **"Child profile not found"** with a link to the caregiver
  **Configuration** page, and **no Talk** (`ChildTablet.tsx`, the `!profile` branch).
- A short server problem therefore takes communication away from a child, which breaks review
  rule 1 (Talk always reachable). Nothing about Talk needs the profile to work:
  - the board falls back to the standard boards (`normalizeCommunicationBoard(undefined)`);
  - the child id comes from the active child;
  - sound defaults to on.

## 2. Intended behaviour

- **Profile request failed** (query error): the tablet opens Talk with the standard boards and a
  short notice: "Couldn't load settings. Talk is using the standard board." It has a
  **Try again** button that refetches. When the refetch succeeds, the notice goes and the child's
  own settings apply.
- **Talk fails open, Playtime fails closed.** While the profile hasn't loaded, Playtime isn't
  offered: no tab, and a `?mode=world` link is ignored. This uses the same path the screen-time
  lock uses (`effectiveVisibleModes`). A caregiver's per-child Playtime setting or screen-time
  choice can't be honoured without the profile, so the tablet doesn't guess.
- **No profile at all** (the query succeeded with 401/404 → `null`): unchanged. "Child profile not
  found" is still correct there.
- **Unchanged:** loading spinner; the "no child selected" screen; voice telemetry stays off without
  a profile (VERIFY-6: no consent known).

## 3. Governance

- `.claude/review-rules.md` rule 1: Talk always reachable.
- Playtime and screen-time settings are caregiver controls. Without them, the restrictive choice
  (no Playtime) is taken.

## 4. Responsibilities

| Unit | Responsibility |
|---|---|
| `client/src/pages/child/ChildTablet.tsx` | Distinguish a failed load from a missing profile; render Talk with the notice; drop Playtime while the profile hasn't loaded |
| `client/src/pages/child/tablet/ProfileLoadNotice.tsx` (new) | The notice and its Try again button |

## 5. Tests (red first)

- **`/api/child-profile` returns 500:**
  - Talk renders: the board and the support row are visible;
  - a tile tap is logged (session log 201);
  - the notice is shown;
  - "Child profile not found" is not shown;
  - there's no Playtime tab, even with `?mode=world` and Learn & Play on.
- **Try again after the server recovers:** the notice goes.
- **`/api/child-profile` returns 404:** still "Child profile not found" (unchanged).

## 6. Evidence (2026-10-10)

**Status:** Confirmed defect, fixed.

**Red before the fix:** with `GET /api/child-profile` → 500, the tablet showed "Child profile not
found" and no Talk. Three of the four tests failed; the 404 case passed, as intended.

**Green after (4/4):**
- **500:** Talk renders with the support row and the "Couldn't load settings" notice; a tap is
  logged (session log 201); there's no Playtime tab, even with `?mode=world` and Learn & Play on.
- **Try again** after the server recovers: the notice goes and the child's profile loads.
- **404:** still "Child profile not found".

Client suite: 98 files, 422 tests.

**Mutation checks** (isolated worktree, clean tree before and after at `163de83`). All 4 killed:

| # | Mutation | Killed by |
|---|---|---|
| P1 | A failed load blocks the tablet again | 3 tests |
| P2 | Playtime fails open | `?mode=world` test |
| P3 | No notice | 3 tests |
| P4 | A 404 renders Talk instead of "not found" | 404 test |

**Runs:**
- `tsc`: clean.
- Local CI mirror (`ci.yml`): 23/23 at `163de83` (4551 unit tests with Postgres).
- Extra jobs: 10/10, with Semgrep (78 rules, 21 changed files) 0 findings.
