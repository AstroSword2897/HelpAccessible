# Phase 0 Gate 0 — verification record

Local automated verification (not a substitute for staging game-day sign-off).

## Track A — `feat/phase-0-platform-gates` (from `main`)

| ID | Check | Result |
|----|-------|--------|
| P0.1 | `assertStoragePolicy` / `createStorage` production ban; unit tests | Pass |
| P0.2 | `requireRedis` auth limiter → 503; OTP unavailable outside tests | Pass (`rateLimitRedis.test.ts`) |
| P0.3 | `REQUIRE_CAPTCHA=1` + provider throw fail-closed | Pass (`auth.captcha.test.ts`) |

**Staging follow-up (human):** kill Redis mid-login → expect 503; boot prod image without `DATABASE_URL` → expect crash.

## Track B — `feat/lap-08-routines-therapist-api`

| ID | Check | Result |
|----|-------|--------|
| P0.5 | Crisis before TTS matches lap-07; functional fault-injection | Pass (verified + existing functional test) |
| P0.4 | Play throw → fallback; Talk still interactive | Pass (`ChildTablet.errorBoundary.test.tsx`) |
| P0.6 | `bash scripts/ci-no-lap-mock-imports.sh` | Pass (6 allowlisted paths) |

**Merge regression:** after lap-08 → main, re-diff `handleBoardHotspot` crisis block vs lap-07 (must not revert to speak-then-crisis).
