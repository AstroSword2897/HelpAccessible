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

## 5. Review round (2026-10-09): verdicts must say what happened

A Greptile review asked for event-level coverage of the child-profile 404 allowance. Reading the
whole verdict path found five places where a run reports something other than what happened. All
are in the test runner; no product code changes.

### Defects

| # | Where | Today | Effect |
|---|---|---|---|
| D1 | `e2e/catalog.spec.ts` catch | Any step error whose text contains "timeout" sets `timedOut`, and then no failure is recorded | A real UI failure, such as an element never appearing within an `expect` wait, is reported as TIMEOUT with empty failures. The Playtime runs on 2026-10-08 showed `{"verdict":"TIMEOUT","failures":[]}` for a stale heading |
| D2 | same | The blocked pattern matches a bare `429` or "rate limit" anywhere in the message | A failure whose message merely contains those characters is reported BLOCKED, which hides it |
| D3 | after the catch | A 429 in the console sets BLOCKED even when there are failures, and BLOCKED outranks FAIL | Real failures are masked |
| D4 | try block | The 5xx and console checks run only when every step succeeded | When a server 500 breaks a step, the run reports a UI failure and the 500 is never listed as a failure |
| D5 | `runner/watch.ts` | The child-profile 404 allowance is a counter consumed by **any** 404 console error, and it depends on the order of the response and console events | An unrelated missing resource can be excused; an expected 404 whose console event arrives first fails the run |

### Intended behaviour

1. **Step errors are classified by one pure function**, `classifyStepError(message)` in the new
   `runner/outcome.ts`:
   - **blocked:** `UNTESTABLE:` messages, lease exhaustion, reCAPTCHA, an HTTP 429 *status*
     (`status of 429`, `429 Too Many Requests`, `HTTP 429`) and "Too many authentication";
   - **timeout:** only Playwright's own test deadline (`Test timeout of N ms exceeded`);
   - **failure:** everything else. `expect` and locator waits that time out are failures, and their
     message is kept.
2. **The 5xx and console checks always run**, after the steps, whether or not a step failed, unless
   the instance wasn't ready (an infra error). A 500 that breaks a step is listed alongside the UI
   failure.
3. **A console 429 makes the run BLOCKED only when nothing else failed.** Otherwise the failures
   stand, and the 429 is listed with them.
4. **The 404 allowance** (`unexpectedConsoleErrors` in `runner/outcome.ts`):
   - a 404 console error whose source URL is `/api/child-profile` is expected;
   - if the browser gives no source URL, one 404 is excused per child-profile 404 response seen,
     and each further 404 is reported;
   - it's evaluated when the run reads the errors, so the order of the response and console events
     doesn't matter.

### Not changed (recorded)

- `runner/evaluator.ts` and `runner/report.ts` (exploratory campaign) also rank UNTESTABLE above
  FAIL. They aren't on the catalog's verdict path (only their own tests call them), so they're left
  as they are; worth aligning when the exploratory runner is next touched.
- A BLOCKED scenario still fails its Playwright test, because the spec expects PASS. That's by
  design: blocked isn't passed.

### Responsibilities

| File | Owns |
|---|---|
| `test/synthetics/runner/outcome.ts` (new) | `classifyStepError`, `unexpectedConsoleErrors` (pure) |
| `test/synthetics/runner/outcome.test.ts` (new) | Each classification rule and the 404 allowance |
| `test/synthetics/runner/watch.ts` | Records raw console entries (text and source URL) and child-profile 404 responses; reports through `unexpectedConsoleErrors` |
| `test/synthetics/runner/watch.test.ts` | Event-level tests with a fake page: response-then-console, console-then-response, an unrelated 404, a second 404 after the allowance, 5xx recorded |
| `test/synthetics/e2e/catalog.spec.ts` | Uses `classifyStepError`; always evaluates 5xx and console; applies the console 429 only when nothing failed |

### Evidence for the review round

- **Red first:**
  - before the change, two of the new event tests failed, each showing D5: an expected 404 whose
    console event came first failed the run, and an unrelated 404 was excused;
  - `outcome.test.ts` failed because the module didn't exist yet.
- **Green:**
  - 30 runner and env tests pass;
  - the full catalog passes 26 / 26 on a throwaway instance on port 3110.
- **Local runs need a free port:** since Docker came back, the AuXel observability stack holds
  port 3100 (Loki), so the run moved to 3110. Readiness now requires our own `/ready` JSON
  (`"status":"ok"`), not just a 200.

## 6. Review round 2 (2026-10-10, PR #197)

Both findings are valid and fixed.

| # | Finding | Intended behaviour | Responsibility | Evidence |
|---|---|---|---|---|
| R2-1 | With a 429 **and** an unrelated console error, `catalog.spec.ts` set `blockedReason` first and its `else if` skipped the other error, so the verdict was BLOCKED instead of FAIL | Errors other than rate limiting are judged first and fail the run whenever they exceed the allowance. A 429 makes the run BLOCKED only when it is the sole problem; otherwise it's reported like any other console error | New pure `judgeConsoleErrors` in `runner/outcome.ts`; `catalog.spec.ts` only calls it | 4 new tests (red: function missing). Mutation: checking the 429 before other errors fails 1 test |
| R2-2 | A child-profile 404 tagged with its URL was excused without using its response allowance, so the same response could also excuse an unrelated source-less 404 | Each child-profile 404 response excuses exactly one console error. Errors tagged with the child-profile URL use up their responses first; only leftover responses excuse source-less 404s. Order-independent | `unexpectedConsoleErrors` subtracts URL-tagged child-profile 404s from the allowance before the loop | 1 new test (red on `ae8b9cd`). Mutation: restoring the old allowance fails it |

Runner suite after the fix: 3 files, 26 tests pass. Typecheck and ESLint are clean on the
changed files.
