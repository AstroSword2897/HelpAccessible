# C-3: Conformance matrix for every route and API group, and its CI check

**Status:** Ticket doc (2026-10-17). Tier B (docs and a CI check; no runtime change).
**Plan:** Block C, first bullet: "`docs/FUNCTIONAL_CONFORMANCE.md`: a matrix of every client route (`App.tsx`) and API
group (`shared/routes.ts`, about 48) ... A CI check fails when a route or API group has no row. Read the test bodies
for V1-critical rows so 'present' means 'asserts the intended behaviour'." C-1 wrote the BLM section.

## 1. Scope (inventory, 2026-10-17)

- **Client routes:** the 26 `<Route path>` entries in `client/src/App.tsx` (plus the not-found fallback).
- **API surface:** every endpoint in `api` and `authApi` (`shared/routes.ts`) and every `/api/...` or `/health`,
  `/ready` path registered with a literal in `server/` (crisis and therapist in `registerPhase4Routes.ts`, Learn &
  Play, the AAC proxy prefix, the assessment item bank, the mail webhook). `/internal/synthetics/*` is test
  infrastructure, listed in one row.
- **V1 scope** (plan §1): Talk, the caregiver and therapist workflow, BLM, the safety gate, crisis, auth and
  account, persistence. Learn & Play, Playtime, routines and assessment AI analysis are off in V1; their rows say
  "Off in V1" and are not V1-critical.

## 2. Intended behaviour

1. Every client route and every API path appears in a row of `docs/FUNCTIONAL_CONFORMANCE.md`, grouped by area,
   with the intended-behaviour source, the tests per layer (unit or route, system, synthetic) and a status.
2. For V1-critical rows the status comes from reading the test bodies: a test that only loads a page or checks a
   status code does not make a row Verified.
3. `npm run check:conformance` fails, naming each missing item, when a client route or an API path has no row.
   A path counts when it appears in the matrix on a path boundary (so `/api/session-logs` is not satisfied by
   `/api/session-logs/daily-counts`). It runs in CI.

## 3. Responsibilities

| Unit | Responsibility |
|---|---|
| `scripts/check-conformance-matrix.ts` | Collects client routes and API paths from the source; reports the ones the matrix lacks |
| `scripts/check-conformance-matrix.test.ts` | The collector finds what the source registers; the boundary rule; a missing path is reported |
| `docs/FUNCTIONAL_CONFORMANCE.md` | One row per area item, with the evidence |
| `.github/workflows/ci.yml` | Runs the check |

## 4. Tests (red first)

1. The check against today's matrix (BLM section only) fails and lists the missing routes and paths.
2. A matrix naming `/api/session-logs/daily-counts` but not `/api/session-logs` reports `/api/session-logs`.
3. The collector finds a literal route registered in `server/registerPhase4Routes.ts` and an `api` entry.
4. After the matrix is complete, the check passes; removing one row makes it fail again (mutation).

## 5. Findings and evidence

(Filled as each section is written.)
