# SYN-1: Synthetics catalog fails for reasons in the test, not the product

New ticket (no Jira key yet; TO CONFIRM the key with the backlog owner). Found by running the full
catalog locally on 2026-10-08. Repository baseline: `origin/main` @ `92dfcad`.

## Evidence that prompted it

Every run used a throwaway instance on port 3100: a new database, synthetics enabled, generated
secrets. Port 3000 and the preview database were not touched.

| Run | Setup | Result |
|---|---|---|
| 1 | As configured, with a random `SYNTHETICS_CAREGIVER_PIN` | **26 / 26 failed.** 23 failed only on "0 console errors" with expected 401, 403 or 404s. `tablet_talk` failed to exit child mode ("A caregiver PIN is required"). The two Playtime scenarios timed out |
| 2 | PIN set to the runner's hard-coded `2468`; console allowlist patched locally | **23 / 26 passed.** Onboarding failed on the expected `GET /api/child-profile` 404; the two Playtime scenarios timed out |
| 3 | Run 2, plus the 404 pattern patched (Learn & Play is on by default in development) | Onboarding passed. Playtime still timed out: the tablet shows the redesigned **"My World"** panel (Train Station, Dino Dig, Break and Stop, Fast Support tray), and the action waits for a heading named "Playtime" or "Play is resting". That stale heading was the only cause of the Playtime timeouts in runs 1 and 2 |

No product defect was found. The patches were local and reverted after each run.

## 1. Intended behaviour

1. **Console allowlist** (`runner/watch.ts`):
   - an expected 401 (signed out), 403 (child-mode denial) or the tolerated `/api/child-profile` 404
     is ignored whatever reason phrase the browser prints;
   - Chrome prints `401 ()` over HTTP/2 (staging behind Caddy) and `401 (Unauthorized)` over
     HTTP/1.1 (local), and both must be ignored;
   - any other console error, and every 5xx, still fails.
2. **Caregiver PIN:**
   - the runner uses the same PIN the server provisions synthetic accounts with
     (`SYNTHETICS_CAREGIVER_PIN`), instead of a hard-coded `2468`;
   - the runner refuses to start without it (4–6 digits), like its other required variables;
   - CI passes it as a repository secret.
3. **Playtime tab** (`open_playtime_tab`):
   - it waits for the My World panel (heading "My World"), or the legacy "Playtime" or
     "Play is resting" headings;
   - when the tablet shows no Playtime tab, the action reports **UNTESTABLE** within 5 s instead of
     failing after 20 s;
   - the tab follows the adaptive contract's visible modes (`ChildTablet.tsx:249`, `:898`), not the
     Learn & Play flag, so a layout that hides Learn and Play has no tab. This is AUX-137's known
     gap D5.

## 2. Governance

| Rule or decision | How this ticket treats it |
|---|---|
| `server/synthetics/caregiverPin.ts`: "never hard-code a production PIN" | The runner now follows it; no PIN is in the code |
| Synthetics never run on production (`.env.example`) | Unchanged |
| **TO CONFIRM (repository owner):** add the `SYNTHETICS_CAREGIVER_PIN` repository secret | The workflow fails its preflight check with a named error until it exists, like the other secrets |
| **TO CONFIRM (product):** is "My World" the intended Playtime tab heading for screen readers? | The test accepts it; nothing in the UI changes |

## 3. Responsibilities

| File | Owns |
|---|---|
| `shared/synthetics/env.ts` | Requires and validates `SYNTHETICS_CAREGIVER_PIN` (`caregiverPin`) with the other runner variables |
| `shared/synthetics/env.test.ts` | The PIN is required, validated and loaded |
| `test/synthetics/runner/watch.ts` | `isExpectedConsoleError(text)`, the allowlist independent of reason phrase; the journey watch uses it |
| `test/synthetics/runner/watch.test.ts` (new) | Both reason-phrase forms are allowed for 401 and 403; other errors aren't; the child-profile 404 is tolerated only when expected |
| `test/synthetics/actions/index.ts` | `SYNTHETIC_PIN` comes from the runner env; `open_playtime_tab` is UNTESTABLE when the Playtime button is absent, and accepts "My World" |
| `.github/workflows/synthetics.yml` | Passes `SYNTHETICS_CAREGIVER_PIN` and checks for it in preflight |
| `docs/MAPS_SYNTHETIC_TESTING.md`, `.env.example` | List the variable |

## 4. Evidence after the fix

- **Unit tests:**
  - `runner/watch.test.ts` (3) and the PIN cases in `shared/synthetics/env.test.ts`. All 6 failed
    before the fix and pass after.
- **Run 4, the full catalog on the fixed code:**
  - 26 / 26 passed on a throwaway instance;
  - a random PIN was given to both the server and the runner;
  - Learn & Play was on, the development default.
- **Run 6, the two Playtime scenarios with `ENABLE_LEARN_AND_PLAY=0` and `VITE_ENABLE_LEARN_AND_PLAY=0`:**
  - `play_comm` is **BLOCKED** ("Fast Support chrome is not enabled"), through the existing check;
  - `tablet_playtime` **fails** on a 404. The tab still renders, because it follows the adaptive
    modes, while the server's Learn & Play routes are off.
  - That mismatch is the AUX-137 D5 gap (client surfaces not gated by the flag). It's reported
    correctly and not hidden; any fix belongs to AUX-137.
