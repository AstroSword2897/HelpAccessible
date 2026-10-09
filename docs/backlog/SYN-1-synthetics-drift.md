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
| 3 | Run 2, plus the 404 pattern patched and Learn & Play turned on | Onboarding passed. Playtime still timed out: the tablet shows the redesigned **"My World"** panel (Train Station, Dino Dig, Break and Stop, Fast Support tray), and the action waits for a heading named "Playtime" or "Play is resting" |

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
   - with Learn & Play off, the action reports **UNTESTABLE** ("Learn & Play is off on this build")
     within seconds, instead of timing out after 20 s;
   - with it on, it waits for the My World panel (heading "My World"), or the legacy "Playtime" or
     "Play is resting" headings.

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

Filled in after the code lands: unit tests red, then green, and a full catalog run on a throwaway
instance.
