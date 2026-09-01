# Adaptive concurrency budget

Load probe: `npx tsx scripts/load-test-adaptive-locks.ts --childId=1 --workers=8 --events=40`

**Gate (staging):** zero HTTP 5xx under concurrent tablet ingest for the same child; advisory lock wait p95 documented in metrics.

Requires authenticated session cookie via `LOAD_TEST_COOKIE` and running server at `LOAD_TEST_BASE_URL`.
