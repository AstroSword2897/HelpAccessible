# Testing strategy

This repo uses a **test pyramid**: fast unit/property checks on every push, heavier in-process stress on demand, and **HTTP load** (k6) only when a server + credentials are available.

```
                    ┌─────────────────┐
                    │  Load (k6)      │  ← parallel HTTP, rate limits, DB — manual / nightly
                    └────────┬────────┘
                             │
                    ┌────────▼────────┐
                    │  E2E (future)     │  ← Playwright / Cypress — not wired yet
                    └────────┬────────┘
                             │
                    ┌────────▼────────┐
                    │  System           │  ← Postgres + Express private bind (`npm run test:system`)
                    └────────┬────────┘
                             │
         ┌───────────────────▼───────────────────┐
         │  Integration: RTL + MSW (*.functional) │
         └───────────────────┬───────────────────┘
                             │
    ┌────────────────────────▼────────────────────────┐
    │  Unit + property (Vitest, fast-check)            │
    └────────────────────────────────────────────────┘
```

### What each layer is for

| Layer | Validates | Does **not** replace |
|-------|------------|----------------------|
| **Unit** | Pure functions, security helpers, config matrices | Network, DB, browser |
| **Property (fast-check)** | Invariants over **random** inputs — edge cases humans miss | System throughput |
| **Functional (RTL + MSW)** | Hooks, fetch paths, UI states **without** a real backend | Real DB locks, TLS |
| **System** | Behavior closed-loop on **Postgres** via private `127.0.0.1` bind; `PUBLIC_APP_URL=https://…` (HTTPS-first; TLS at edge) | Browser E2E, Caddy TLS, multi-service chaos |
| **Deterministic stress** (50k×3 loops) | CPU-bound regression on normalization / ordering | Concurrency, heap leaks |
| **Concurrent stress** (`Promise.all`) | Many parallel async chains; catches mistakes if shared mutable state is added | Multi-process load |
| **Memory stress** (`--expose-gc`) | Heap growth bounded after many allocations (when GC exposed) | Native leaks in native addons |
| **k6** | Concurrent HTTP clients, latency, failures under load | React render performance |

---

## Commands (CI tiers)

### Tier 1 — **every PR** (~2s typical)

```bash
npm run check   # TypeScript
npm test        # Unit, security, property, functional UI — excludes test/stress and test/system
```

### Tier 1b — **system** (CI with Postgres; skip locally without `DATABASE_URL`)

```bash
# PUBLIC_APP_URL=https://localhost DATABASE_URL=postgres://… npm run test:system
npm run test:system
```

Closed-loop behavioral learning against real Postgres (`test/system/*.system.test.ts`). Private Node bind uses `http://127.0.0.1`; public URL stays HTTPS-first.

### Tier 2 — **pre-release / optional CI**

```bash
npm run test:stress          # In-process: 150k deterministic + concurrent + memory (skipped without GC)
```

### Tier 3 — **nightly / pre-prod**

```bash
npm run test:stress:gc       # Same as test:stress but enables heap test (Node --expose-gc)
npm run test:nightly         # npm test + stress with GC
```

### Tier 4 — **manual** (needs running server + cookie)

```bash
# See test/load/README.md
k6 run test/load/k6-session-logs.js
```

---

## Environment variables

| Variable | Used by | Default |
|----------|---------|---------|
| `STRESS_ITERATIONS` | `test/stress/communication-board.stress.test.ts` | `50000` |
| `CONCURRENCY_STRESS` | `communication-board.concurrent.test.ts` | `2000` |
| `PER_TASK_OPS` | concurrent test (ops per parallel chain) | `50` |
| `MEMORY_STRESS_OPS` | memory test | `400000` |
| `MEMORY_MAX_HEAP_GROWTH` | memory test (bytes) | `80 * 1024 * 1024` |

---

## Property-based tests

`test/property/communication-board.property.test.ts` uses **fast-check** to generate arbitrary JSON and structured boards, then asserts invariants (never throw, valid icons, permutation of intents, etc.). This is **fuzz/property** coverage, distinct from fixed loops.

---

## Stress vs “real” system stress

- **150k sequential loops** in `communication-board.stress.test.ts` → deterministic **CPU / logic** regression detection.
- **`communication-board.concurrent.test.ts`** → many **parallel microtasks** (`Promise.all`) — not multi-threaded CPU parallelism, but catches async scheduling issues and documents the limit of in-process simulation.
- **True production load** → **k6** (or similar) against a running API with realistic concurrency and auth.

Do **not** equate loop count with load testing; use the table above.

---

## Frontend functional tests & logs

Files matching `**/*.functional.test.tsx` use React Testing Library + MSW.

- **`client/src/pages/child/ChildTablet.functional.test.tsx`** — profile load, AAC tap → `POST /api/session-logs`, Learn lock, assessment copy, crisis-before-TTS, mode URL sync.
- **`server/routes/registerLearnAndPlayRoutes.test.ts`** — Learn & Play HTTP auth/ownership/idempotency/telemetry gates.
- **`client/src/lib/learn-and-play/offlineQueue.test.ts`** — IndexedDB outbox enqueue / fail-retain / replay / dedupe.
- **`client/src/services/learn-and-play/completeActivityTrial.test.ts`** — mismatch gate, help step-down, stars / high-water.

Artifacts (gitignored):

- `test-results/frontend-functional-flow.jsonl`
- `test-results/frontend-functional-summary.json`

- **`scripts/ci-no-lap-mock-imports.sh`** — CI guard: `mockSnapshotsForChild` only from allowlisted runtime files (`scripts/mock-import-allowlist.json`).

### Learn & Play E2E backlog (Playwright/Cypress — not implemented yet)

1. Caregiver login → Learn & Play → consent → Why This  
2. Tablet Play → domain → activity → stars / level-up  
3. Routine editor → `/play/routine` complete  
4. Therapist mismatch override happy path  
5. Shared device: two children, consent isolation  

---

## Accessibility

Tab buttons on the child tablet use **`aria-label`** and **`aria-pressed`** for stable, accessible queries.

---

## Related

- **[test/load/README.md](../test/load/README.md)** — k6 session-logs script
- **[README.md](../README.md)** — quick testing commands
- **[docs/LEARN_AND_PLAY_PRIVACY.md](./LEARN_AND_PLAY_PRIVACY.md)** — LAP data boundaries + consent keys
