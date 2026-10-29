# Load evidence: the BLM and the adaptive engine (READY-1 §4.2)

**How to re-run:** `ADMIN_DATABASE_URL=postgres://<user>@localhost:5432/postgres npm run bench:engines`.
- It creates a fresh, fully migrated database (`auxel_bench_<pid>`), seeds it in bulk, measures, and drops the
  database at exit.
- Redis keys use a per-run prefix and expire on their own.
- It refuses any database whose name lacks `bench`.
- `BENCH_REPORT=<file>` also writes the table below.

**Where it ran (2026-10-29):** one Apple M3 Pro laptop (18 GB) with local Postgres and Redis, and a single Node
process. These are single-host numbers. A cloud deployment needs its own run on the release database (D-17).

## Results

| Measure | Result | Budget |
|---|---|---|
| BLM pipeline alone, 500 events | median 3.6 ms, p95 6.6 ms | — |
| BLM pipeline alone, 2,000 events | median 10.8 ms, p95 17 ms | — |
| BLM pipeline alone, 8,000 events (default cap) | median 52.2 ms, p95 53.9 ms | p95 < 250 ms |
| BLM pipeline alone, 15,000 events (hard cap) | median 117.5 ms, p95 122.5 ms | p95 < 500 ms |
| Recommendations end to end, 8,000 events, `legacy` loader (reads 400) | cold median 10.8 ms (p95 64.5); cached 6.6 ms | p95 < 500 ms |
| Recommendations end to end, 8,000 events, `active` loader (reads 8,000) | cold median 97.6 ms (p95 112.8); cached 59.9 ms | p95 < 500 ms |
| 50 households at once, 1,000 events each, `legacy` | p50 217 ms, p95 281 ms; all done in 287 ms | p95 < 1 s |
| 50 households at once, 1,000 events each, `active` | p50 446 ms, p95 465 ms; all done in 466 ms | p95 < 1 s |
| Adaptive: 50 children tapping at once (2,000 events) | p50 42 ms, p95 53 ms; 1,141 events/s | p95 < 250 ms |
| Adaptive: one child, 100 events at once | 100 stored, each once (per-child lock); p95 133 ms | every event stored once |
| Adaptive bytes per tap (tables and indexes) | single 5,304 B; grouped by 5: 1,106 B (4.8× less) | — |

Every budget is met on this host.

## What the numbers mean
- **The loaders read different amounts:**
  - `legacy`, today's default, reads the newest 200 ABC entries and 200 taps. That's 400 of 8,000 here. Its metadata
    now says so (READY-1 §6).
  - `active` reads the whole window up to the cap. It costs about 90 ms more per cold request at 8,000 events, and
    about twice the time with 50 households at once.
  - Moving to `active` (the runbook's shadow → active soak) is affordable at these sizes.
- **What the cache saves:** recommendations are cached in Redis, keyed by the inputs. A cached request still loads the
  window's events from Postgres to build the key, so it saves the pipeline's work but not the read. With `active` at
  8,000 events, that read is most of the 60 ms.
- **The adaptive engine:** a child's events are serialized by a Postgres transaction lock, so a burst is stored once
  each, in order. Grouping Talk successes (READY-1 §4.1) cuts the stored bytes per tap by about 4.8 times for a burst
  of 5.
- **Not measured here:**
  - many app instances against one database;
  - a managed cloud database's latency;
  - mobile networks;
  - more than 50 households at once.
