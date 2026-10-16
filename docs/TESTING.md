# Testing strategy

This repo uses a **test pyramid**: fast unit/property checks on every push, heavier in-process stress on demand, and **HTTP load** (k6) only when a server + credentials are available.

```
                    ┌─────────────────┐
                    │  Load (k6)      │  ← parallel HTTP, rate limits, DB — manual / nightly
                    └────────┬────────┘
                             │
                    ┌────────▼────────┐
                    │  Synthetics E2E   │  ← Playwright catalog (`npm run test:synthetics`); MAPS adversarial subset nightly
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

### Tier 1 — **every PR** (Postgres service in CI)

```bash
npm run check   # TypeScript
npm test        # Unit, security, property, functional UI — excludes test/stress and test/system
```

CI also runs `drizzle-kit push`, applies SQL migrations, and **`server/storageParity.test.ts`** against the job Postgres (`DATABASE_URL`). Locally, parity tests skip without `DATABASE_URL` unless `CI=true` (then they fail fast).

CI also runs `scripts/ci-eslint-new.mjs` (fails on **new** ESLint errors in changed files only), `npm run check:migration-numbers`, the migration runner on a fresh database (a second run must apply nothing), and the guard scripts in the `behavior-gates` job: Playtime and assessment BLM walls, the Playtime reward-mechanics wall, and `npm run release:manifest -- --expect release/v1.0.features.json`.

Synthetics catalog: see [MAPS_SYNTHETIC_TESTING.md](./MAPS_SYNTHETIC_TESTING.md).

**Test the combination.** A passing branch is not proof the branches pass together. When several PRs are open, merge them into a throwaway branch and run Tier 1, Tier 1b and the synthetics there; this is how a table added by one PR that another PR's account-deletion list did not know, and a storage key renamed in one PR and still read by another's tests, were found.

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

## Production-gate tests (contract + functional)

Where a gate matters for production, cover it twice: a **contract** check (JSON shape, flag, storage write) and a **functional** check (what a caregiver/child sees, or what HTTP returns). Targeted run:

```bash
npx vitest run server/routing.test.ts server/adaptiveEngine.test.ts server/routes/registerLearnAndPlayRoutes.test.ts \
  client/src/lib/learn-and-play/featureFlag.test.ts client/src/components/layout/DashboardLayout.nav.test.tsx \
  client/src/pages/learn-and-play/LearnAndPlayUnavailable.test.tsx client/src/pages/child/ChildTablet.functional.test.tsx
npm run verify:routes
npm run check:instructional-all   # needs `rg` on PATH (`brew install ripgrep`)
```

| Gate | Contract | Functional |
|------|----------|------------|
| Probes vs SPA | `server/routing.test.ts` — `GET /health` is `{ status: "ok" }` JSON with **no** `checks`; `/ready` includes `checks`; `/api` is JSON 404 | `npm run verify:routes` (same file) |
| Learn & Play UI | `featureFlag.test.ts` — production unset → off; `"1"`/`"true"` → on; non-prod default on; `"0"`/`"false"` → off | Dashboard nav omits **Learn & Play** when the flag is off (`DashboardLayout.nav.test.tsx`); `LearnAndPlayUnavailable.test.tsx` heading + durable-storage copy; Play variant has no dashboard sidebar |
| Learn & Play API | — | `registerLearnAndPlayRoutes.test.ts` production `FEATURE_DISABLED` |
| Adaptive / Talk | `adaptiveEngine.test.ts` — after `SENSORY_OVERLOAD_DETECTED`, `listInstructionalDecisions` is non-empty; `communicationAlwaysAvailable` and `visibleModes` include `"communicate"` | `ChildTablet.functional.test.tsx` — `MINIMAL_OVERLOAD` contract: Talk tab + AAC tiles stay, Learn/Play tabs gone, tile tap still POSTs a session log |

Do **not** add GitHub branch-protection tests or a production `process.exit` harness here. After merge, a repo admin must mark the **instructional-safety** check required on `main`.

---

## Frontend functional tests & logs

Files matching `**/*.functional.test.tsx` use React Testing Library + MSW.

- **`client/src/pages/child/ChildTablet.functional.test.tsx`** — profile load, AAC tap → `POST /api/session-logs`, Learn lock, assessment copy, crisis-before-TTS, mode URL sync, **Talk stays under `MINIMAL_OVERLOAD`** (`visibleModes: ["communicate"]`).
- **`client/src/pages/learn-and-play/LearnAndPlayUnavailable.test.tsx`** — feature-off heading and durable-storage copy; Play variant has no dashboard chrome.
- **`client/src/components/layout/DashboardLayout.nav.test.tsx`** — `isNavActive` plus flag-gated **Learn & Play** nav link.
- **`server/routes/registerLearnAndPlayRoutes.test.ts`** — Learn & Play HTTP auth/ownership/idempotency/telemetry gates and production `FEATURE_DISABLED`.
- **`client/src/lib/learn-and-play/offlineQueue.test.ts`** — IndexedDB outbox enqueue / fail-retain / replay / dedupe.
- **`client/src/services/learn-and-play/completeActivityTrial.test.ts`** — mismatch gate, help step-down, stars / high-water.

Artifacts (gitignored):

- `test-results/frontend-functional-flow.jsonl`
- `test-results/frontend-functional-summary.json`

- **`scripts/ci-no-lap-mock-imports.sh`** — CI guard: `mockSnapshotsForChild` only from allowlisted runtime files (`scripts/mock-import-allowlist.json`).

### Learn & Play E2E backlog

Playwright synthetic journeys now cover the dashboard Learn & Play page, the tablet Playtime tab and play-comm Fast Support (`test/synthetics/catalog/`). These end-to-end flows are still not covered:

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
- **[ARCHITECTURE.md](../ARCHITECTURE.md)** — architecture-relevant test table (probes, Learn & Play gate, Talk under overload)
- **[docs/INSTRUCTIONAL_SAFETY_LAYER.md](./INSTRUCTIONAL_SAFETY_LAYER.md)** — Phase 0.12 tests that define done
- **[docs/LEARN_AND_PLAY_PRIVACY.md](./LEARN_AND_PLAY_PRIVACY.md)** — LAP data boundaries + consent keys
