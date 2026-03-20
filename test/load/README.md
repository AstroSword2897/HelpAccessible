# Load testing (k6)

Vitest stress loops validate **pure logic** in-process. **k6** (or JMeter, Locust, Grafana k6 Cloud) validates **HTTP throughput**, rate limits, DB contention, and connection behavior under **parallel clients**.

## Prerequisites

- [k6](https://k6.io/docs/get-started/installation/) installed
- App server running (`npm run dev` or production)
- A valid session cookie for an authenticated user with a child profile

## Get a session cookie

1. Log in through the app in a browser.
2. DevTools → Application → Cookies → copy `auxel_session` value.
3. Export as `K6_SESSION_COOKIE='auxel_session=<paste>'` (or just the cookie value; the script normalizes).

## Run

```bash
export BASE_URL=http://localhost:3000
export K6_SESSION_COOKIE='auxel_session=YOUR_TOKEN_HERE'
export K6_VUS=50
export K6_DURATION=2m
k6 run test/load/k6-session-logs.js
```

Tune `K6_VUS` and `K6_DURATION` for heavier runs. Prefer **staging** or **local** first; do not point uncontrolled load at production without approval.

## What this does *not* cover

- Browser rendering / React reconciliation (use Playwright or Cypress for that).
- WebSocket behavior (not used here).

## CI

Load tests are **nightly / manual** — not part of `npm test`. See [docs/TESTING.md](../../docs/TESTING.md) for the test pyramid.
