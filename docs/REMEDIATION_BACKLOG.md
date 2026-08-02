# AuXel Remediation Backlog

Canonical engineering backlog from the enterprise integration audit ([`Report.md`](../Report.md)).

**Process:** One git commit per task ID. Do not bundle unrelated tasks.

**Scorecard (from audit):** Architecture 7.5 · Code 7 · Security 7.5 · Performance 6 · Scalability 5.5 · Testing 7 · Docs 8.5 · DX 7.5.

**Maturity:** Senior product monolith with staff-level foundations (outbox, contracts, governance, OTEL)—not yet enterprise multi-service production.

---

## Locked product decisions

| ID | Decision |
|----|----------|
| **B19** | **Talk stays unfiltered by assessment.** Learn/Play keep assessment-driven complexity. No Talk-board filtering feature. |
| **C4** | **Keep** `mlplatform/` scaffold + migrations/docs. **Defer** live feature banking and consumers. **C5/C6 are Deferred** until an explicit product go-ahead. |

---

## Deferred / non-actionable audit notes

These findings are intentionally **not** tasks:

1. MemoryStorage dual implementation (intentional for tests/dev)
2. General websocket UI sync for recommendations (defer until Phase 6 consumers need it)
3. ABAC / fine-grained auth beyond `assertOwnsChild` + therapist links
4. Full 400-file review templates (patterns + exemplars sufficient)
5. Live pen test / WCAG lab certification (out of engineering backlog)

---

## Dependency graph

```mermaid
flowchart LR
  A1 --> B14
  A1 --> B15
  A4 --> B10
  A4 --> C10
  A5 --> B13
  B1 --> B2
  B8 --> C1
  B10 --> C1
  C4 -.->|defers| C5
  C4 -.->|defers| C6
  C7 --> C8
  C7 --> C9
```

**Parallel workstreams (suggested):**
1. Security/telemetry: A1 → A2 → A3 → B14 → B15
2. Deploy/ops: A4 → B10 → C10 → C7 → C8/C9
3. Frontend quality: A5 → B5 → B6 → B12 → B13

Up to **22 tasks** have zero hard dependencies and can start in parallel after Phase A critical path items land.

---

# Phase A — Critical Stabilization

## A1 — Remove raw child IDs from crisis telemetry

| Field | Value |
|-------|-------|
| Effort | S |
| Dependencies | None |
| Priority | P0 |

**Problem:** Crisis OTEL spans attach raw numeric `child.id`, which is PII-adjacent and violates G6-style redaction expectations.

**Evidence:** `server/crisisEngine.ts` passes `{ "child.id": childId }` into `withSpan`.

**Scope:** Crisis span attributes only; do not change domain persistence or API payloads.

**Steps:**
1. Replace raw `child.id` with omitted attribute or non-reversible `child.id_hash`.
2. Update tests that assert span attrs.
3. Document attribute convention in `docs/OBSERVABILITY.md` if needed.

**Acceptance:** No raw numeric `child.id` on crisis spans; tests green.

**Test plan:** Crisis engine / routes tests; grep for `"child.id"` in span attrs.

**Risks:** Slightly harder to correlate traces to a child in support tools—use hash or internal logs with redaction instead.

**Rollout:** Deploy anytime; no migration.

---

## A2 — Make OTP attempt tracking atomic

| Field | Value |
|-------|-------|
| Effort | S |
| Dependencies | None |
| Priority | P0 |

**Problem:** OTP attempt counter is read-modify-write and can lose increments under concurrency.

**Evidence:** `server/storage/db/auth.ts` `incrementPasswordResetOtpAttempts` selects then updates.

**Scope:** DB + MemoryStorage increment paths; auth verify-reset-otp lockout semantics unchanged.

**Steps:**
1. Use `UPDATE … SET attempts = attempts + 1 WHERE id = $1`.
2. Mirror atomic increment in memory storage.
3. Add/adjust unit test for increment semantics.

**Acceptance:** Concurrent increments cannot lose counts; lockout still enforced.

**Test plan:** Auth storage tests; hacking-attempts / password-reset tests.

**Risks:** Low.

**Rollout:** Deploy anytime.

---

## A3 — Redis-backed global rate limits

| Field | Value |
|-------|-------|
| Effort | M |
| Dependencies | Redis available in production (optional locally) |
| Priority | P0 |

**Problem:** In-process rate limits do not share state across replicas.

**Evidence:** `server/security/rateLimit.ts` uses an in-memory `Map`.

**Scope:** `authRateLimit`, `apiRateLimit`, and OTP send rate limits; fallback to in-process when Redis is unavailable.

**Steps:**
1. Reuse existing Redis client patterns (sessions/outbox).
2. Implement INCR/EXPIRE (or equivalent) keyed limits.
3. Keep `resetRateLimitStateForTests` for Vitest.
4. Document env/behavior in `docs/REDIS.md` or SECURITY docs.

**Acceptance:** Shared limits with Redis; mocked Redis + fallback tests pass; single-process without Redis matches prior semantics.

**Test plan:** `rateLimit` / hacking-attempts tests with mock Redis.

**Risks:** Redis outage must fail open to local limiter (not fail closed for all traffic unless product requires otherwise)—document chosen policy.

**Rollout:** Enable Redis in prod first; deploy app; verify 429s under load.

---

## A4 — Production Dockerfile + compose app service

| Field | Value |
|-------|-------|
| Effort | M |
| Dependencies | None |
| Priority | P0 |

**Problem:** No Node app image; compose is sidecars only.

**Evidence:** Only `mlplatform/Dockerfile`; `docker-compose.yml` has redis/observability/caddy.

**Scope:** Root multi-stage Dockerfile + `app` service; document required env (`DATABASE_URL`, Redis, secrets).

**Steps:**
1. Multi-stage build → run `dist` server.
2. Add `app` service depending on redis; Postgres remains external unless already documented otherwise.
3. Update README/deploy notes and `.env.example` if present.

**Acceptance:** `docker compose build app` succeeds; health endpoint reachable per docs.

**Test plan:** Local compose build + healthcheck smoke.

**Risks:** Image size / build time; secret injection mistakes—use env files, not baked secrets.

**Rollout:** Staging first.

---

## A5 — Decompose ChildTablet + accessibility

| Field | Value |
|-------|-------|
| Effort | XL |
| Dependencies | None |
| Priority | P0 |

**Problem:** `ChildTablet.tsx` is a ~1080 LOC god component; weak a11y (no live region / reduced-motion).

**Evidence:** Audit Phase 4/9; framer-motion without `prefers-reduced-motion`.

**Scope:** Extract Talk/Learn/Play modules; add `aria-live`; respect reduced-motion; keep `/child` behavior stable.

**Steps:**
1. Split into colocated modules under `client/src/pages/child/` or `components/child/tablet/`.
2. Add live region for feedback.
3. Short-circuit animations when reduced-motion is preferred.
4. Keep/extend functional tests.

**Acceptance:** Route stable; shell much smaller; live region + reduced-motion present; tests pass.

**Test plan:** `ChildTablet.functional.test.tsx` + targeted a11y assertions.

**Risks:** Regression in tablet UX; large diff—keep one commit but review carefully.

**Rollout:** Feature-flag not required if tests cover paths.

---

# Phase B — Professionalization

## B1 — CI coverage gates

| Field | Value |
|-------|-------|
| Effort | S |
| Dependencies | None |

**Problem:** Coverage tooling exists (`@vitest/coverage-v8`) but CI does not fail on thresholds.

**Evidence:** Audit Phase 8.7; `package.json` has coverage package.

**Scope:** Vitest coverage thresholds in CI for critical packages/paths; start with achievable floors.

**Steps:** Configure coverage reporter + thresholds; wire CI job; document in `docs/TESTING.md`.

**Acceptance:** CI fails when coverage drops below floors.

**Test plan:** CI dry-run on a PR that lowers coverage.

**Risks:** Flaky threshold if floors too high—set conservative baselines first.

**Rollout:** CI-only.

---

## B2 — Expand route/page test coverage

| Field | Value |
|-------|-------|
| Effort | L |
| Dependencies | B1 |

**Problem:** Behavior routes well tested; many registrars and pages thinner.

**Evidence:** Audit 9.4.

**Scope:** Priority gaps: auth pages, tablet edge cases, voice/mail niche paths as ROI allows.

**Steps:** Inventory uncovered routes; add HTTP + RTL tests; raise floors gradually.

**Acceptance:** Measurable coverage increase on targeted modules; B1 gates still green.

**Test plan:** New tests in CI.

**Risks:** Test maintenance cost.

**Rollout:** Incremental PRs if needed; still one commit per task when executed as one unit.

---

## B3 — Contract drift coverage (auth/tablet/voice)

| Field | Value |
|-------|-------|
| Effort | M |
| Dependencies | None |

**Problem:** Contracts cover events + subset of HTTP; auth/tablet/voice under-snapshotted.

**Evidence:** `contracts/` + drift CI; audit 2.6.

**Scope:** Expand contract snapshots for auth, tablet ingest, voice proxy schemas.

**Steps:** Add snapshots; ensure drift job fails on schema drift.

**Acceptance:** Drift CI covers new surfaces.

**Test plan:** Intentional schema change fails CI.

**Risks:** Snapshot churn.

**Rollout:** CI-only.

---

## B4 — Client-side Zod parsing for critical responses

| Field | Value |
|-------|-------|
| Effort | M |
| Dependencies | None |

**Problem:** Server Zod is authoritative; client often trusts JSON shapes for tablet/crisis.

**Evidence:** Audit 2.3.

**Scope:** Parse critical responses with shared Zod (tablet events ack, crisis list, adaptive contract).

**Steps:** Wrap fetch helpers; surface parse errors safely; add tests.

**Acceptance:** Critical hooks reject/malform-handle bad JSON.

**Test plan:** Hook unit tests with bad payloads.

**Risks:** Over-strict parsing breaks older servers—version carefully.

**Rollout:** Gradual.

---

## B5 — Standardize mutations through hooks

| Field | Value |
|-------|-------|
| Effort | M |
| Dependencies | None |

**Problem:** Ad-hoc `fetch` in Configuration/voice/onboarding bypasses hooks.

**Evidence:** Audit 2.2.

**Scope:** Move mutations into `client/src/hooks/`; pages call hooks only.

**Steps:** Inventory ad-hoc fetches; create/extend hooks; delete duplicates.

**Acceptance:** No ad-hoc API `fetch` in targeted pages (except justified exceptions documented).

**Test plan:** Hook + page tests.

**Risks:** Medium refactor surface.

**Rollout:** Page-by-page within the task.

---

## B6 — Shared loading/error/empty components (all pages)

| Field | Value |
|-------|-------|
| Effort | M |
| Dependencies | None |

**Problem:** Mixed loading/error/empty UX quality across dashboard/auth.

**Evidence:** Audit 2.5.

**Scope:** Shared primitives; adopt on dashboard + auth + tablet banners where missing.

**Steps:** Add components; replace one-off spinners/messages; document usage.

**Acceptance:** All major pages use shared primitives.

**Test plan:** Snapshot/RTL smoke on a few pages.

**Risks:** Visual churn.

**Rollout:** Progressive adoption in one commit or staged if size forces split—prefer one task commit.

---

## B7 — Document cache keys/TTLs/invalidation

| Field | Value |
|-------|-------|
| Effort | S |
| Dependencies | None |

**Problem:** Server prompt/behavior caches and TanStack keys under-documented.

**Evidence:** Audit 2.7.

**Scope:** Docs only: keys, TTLs, invalidation on care-plan apply.

**Steps:** Write section in `docs/` (e.g. CACHING.md or OPERATIONS); link from INTEGRATION.

**Acceptance:** Engineers can find key/TTL/invalidation map.

**Test plan:** Doc review.

**Risks:** Docs drift—tie to B8 when snapshots change.

**Rollout:** Docs-only.

---

## B8 — Cache/snapshot behavior recommendations

| Field | Value |
|-------|-------|
| Effort | L |
| Dependencies | None |

**Problem:** Recommendations GET recomputes expensive pipeline.

**Evidence:** Audit 6.2.

**Scope:** Persist or cache recommendation snapshots; invalidate on relevant writes.

**Steps:** Design snapshot table or Redis cache; wire GET; invalidate on ABC/care-plan events; metrics.

**Acceptance:** Hot path serves snapshot/cache; correctness under invalidation tests.

**Test plan:** Behavior recommendation tests + load smoke.

**Risks:** Stale recommendations—TTL + explicit invalidation required.

**Rollout:** Feature flag or shadow compare first if available; else careful deploy.

---

## B9 — Split `db/behavior.ts` by responsibility

| Field | Value |
|-------|-------|
| Effort | M |
| Dependencies | None |

**Problem:** Fat storage module hurts cohesion/reviewability.

**Evidence:** Audit 9.5; `server/storage/db/behavior.ts`.

**Scope:** Split into focused modules (events, recommendations, analysis, etc.) without API behavior change.

**Steps:** Extract files; re-export from facade if needed; keep tests green.

**Acceptance:** Smaller modules; `DatabaseStorage` API unchanged.

**Test plan:** Existing behavior/storage tests.

**Risks:** Import cycles—use careful boundaries.

**Rollout:** Refactor-only.

---

## B10 — Nightly stress workflow

| Field | Value |
|-------|-------|
| Effort | M |
| Dependencies | A4 |

**Problem:** No nightly stress in CI.

**Evidence:** Audit 8.7.

**Scope:** Scheduled workflow that boots app (compose/image) and runs stress/smoke under load.

**Steps:** GitHub Actions schedule; reuse Dockerfile; publish artifacts/metrics summary.

**Acceptance:** Nightly job runs; failures visible.

**Test plan:** Manual workflow_dispatch.

**Risks:** Flaky CI / cost—cap duration.

**Rollout:** Actions-only.

---

## B11 — Optimize dashboard query fan-out

| Field | Value |
|-------|-------|
| Effort | M |
| Dependencies | None |

**Problem:** Dashboard fans out many parallel queries.

**Evidence:** Audit 6.1.

**Scope:** Batch or consolidate Overview/related queries; preserve UX.

**Steps:** Profile network; introduce combined endpoints or dependent queries; update hooks.

**Acceptance:** Fewer round-trips on Overview without correctness loss.

**Test plan:** Hook/page tests; manual network panel check.

**Risks:** Over-coupling endpoints.

**Rollout:** Careful.

---

## B12 — Route-based lazy loading

| Field | Value |
|-------|-------|
| Effort | S |
| Dependencies | None |

**Problem:** Heavy dashboard charts inflate initial SPA bundle.

**Evidence:** Audit 6.5.

**Scope:** `React.lazy` / dynamic import for heavy dashboard routes.

**Steps:** Lazy-load chart-heavy pages; suspense fallbacks via B6 primitives if available.

**Acceptance:** Measurable smaller initial chunk for home/auth path.

**Test plan:** Build analyzer or size note; smoke navigation.

**Risks:** Suspense flicker—use shared loading UI.

**Rollout:** Frontend-only.

---

## B13 — Reduced-motion support (all animated UI)

| Field | Value |
|-------|-------|
| Effort | S |
| Dependencies | A5 partial (tablet); extend globally |

**Problem:** Animations elsewhere may ignore `prefers-reduced-motion`.

**Evidence:** Audit 6.3 / A5 follow-on.

**Scope:** Audit framer-motion / CSS transitions app-wide; disable or shorten when reduced-motion.

**Steps:** Shared helper; apply to remaining animated surfaces.

**Acceptance:** No non-essential motion when preference set.

**Test plan:** Unit test helper; manual OS preference check.

**Risks:** Low.

**Rollout:** Frontend-only.

---

## B14 — Crisis fired alerts + adaptive conflict metrics

| Field | Value |
|-------|-------|
| Effort | M |
| Dependencies | A1 |

**Problem:** Observability gaps for crisis.fired alerts and adaptive conflict gauge coverage.

**Evidence:** Audit 8.3.

**Scope:** Prometheus rules / Alertmanager + ensure adaptive conflict metric is emitted/dashboarded.

**Steps:** Add alerts; wire dashboards; verify no PII in alert labels (post-A1).

**Acceptance:** Alert fires in staging synthetic; dashboards show conflict series.

**Test plan:** Metrics unit tests; alert rule unit if present.

**Risks:** Alert noise—tune thresholds.

**Rollout:** Observability config deploy.

---

## B15 — Instrument `journeyEngine`

| Field | Value |
|-------|-------|
| Effort | S |
| Dependencies | A1 (telemetry allowlist discipline) |

**Problem:** `journeyEngine` uninstrumented.

**Evidence:** Audit 8.3.

**Scope:** Spans/metrics without raw child ids.

**Steps:** Add `withSpan` / counters; document; tests.

**Acceptance:** Traces show journey spans; no raw child id attrs.

**Test plan:** Engine unit tests with span mock if available.

**Risks:** Low.

**Rollout:** Deploy anytime.

---

## B16 — Backend pagination/filtering/projection for analytics

| Field | Value |
|-------|-------|
| Effort | M |
| Dependencies | None |

**Problem:** Heavy analytics paths lack consistent pagination/projection.

**Evidence:** Audit 3.3.

**Scope:** Add limit/cursor/fields where list endpoints can explode.

**Steps:** Schema inputs; storage queries; client hooks update.

**Acceptance:** Default limits enforced; large datasets do not unbounded-fetch.

**Test plan:** Route tests for limit caps.

**Risks:** Breaking clients—keep compatible defaults.

**Rollout:** Additive query params.

---

## B17 — Full OpenAPI documentation generation

| Field | Value |
|-------|-------|
| Effort | M |
| Dependencies | None |

**Problem:** No generated OpenAPI for all routes; contracts are partial.

**Evidence:** Audit 1.4.

**Scope:** Generate OpenAPI from `shared/routes.ts` / Zod (or equivalent) and publish artifact.

**Steps:** Choose generator approach; CI artifact; doc link.

**Acceptance:** OpenAPI file covers registered HTTP APIs; CI keeps it fresh.

**Test plan:** Drift check vs routes.

**Risks:** Generator gaps for Express edge cases.

**Rollout:** Docs/CI.

---

## B18 — Voice service health check + graceful degradation

| Field | Value |
|-------|-------|
| Effort | M |
| Dependencies | C10 partial (image helps prod); can land health/degrade without full C10 |

**Problem:** Voice optional path underused when service down; degradation unclear.

**Evidence:** Audit 5.1 / 3.2.

**Scope:** Health probe from Node proxy; UI/server degrade to browser TTS without hard failures.

**Steps:** Health endpoint cache; proxy timeout policy; client fallback already partially present—unify messaging.

**Acceptance:** App usable when voice-service down; health visible to ops.

**Test plan:** Mock downed voice; tablet still speaks via browser path.

**Risks:** False unhealthy flaps—debounce.

**Rollout:** Compatible with missing voice.

---

## B19 — Decide: assessment-driven Talk-board complexity

| Field | Value |
|-------|-------|
| Effort | S |
| Dependencies | None |
| Status | **Decided** |

**Problem:** Audit asked whether Talk should filter by assessment like Learn/Play.

**Decision:** **Talk stays unfiltered.** Assessment continues to drive Learn/Play complexity / domain scores only.

**Scope:** Document decision (this backlog + short note in `docs/INTEGRATION.md` or ADR when task is executed).

**Acceptance:** Decision recorded; no Talk filtering code added.

**Test plan:** N/A (docs).

**Risks:** None.

**Rollout:** Docs-only.

---

## B20 — Reduce type-cast debt + align TS/Python envelope

| Field | Value |
|-------|-------|
| Effort | M |
| Dependencies | None |

**Problem:** Cast-heavy insert mapping; TS vs Python mlplatform envelope mapping duplicated conceptually.

**Evidence:** Audit 5.4.

**Scope:** Tighten types on hot storage paths; share envelope fixtures/golden vectors between TS contracts and Python tests where practical.

**Steps:** Remove unnecessary casts; add shared golden JSON; Python tests consume same fixtures.

**Acceptance:** Fewer casts on touched paths; envelope golden shared.

**Test plan:** Contract + mlplatform tests.

**Risks:** Low.

**Rollout:** Refactor + tests.

---

# Phase C — Enterprise Readiness

## C1 — Build Phase 6 stream consumers

| Field | Value |
|-------|-------|
| Effort | XL |
| Dependencies | B8, B10 |

**Problem:** Adaptive/crisis still dual-path in-process; stream consumers deferred.

**Evidence:** `docs/EVENTS.md` Phase 6 cutover checklist.

**Scope:** Consumers with `eventId` dedupe; `$` groups; gate/disable inline side effects; lag SLOs.

**Steps:** Implement consumers; cutover checklist; DLQ/metrics; stress via B10.

**Acceptance:** Side effects applied once via streams in target env; inline path gated.

**Test plan:** System closed-loop + stress; dual-publish detection tests.

**Risks:** Double application—strict gating required.

**Rollout:** Staging cutover then prod.

---

## C2 — Service extraction boundaries (G5)

| Field | Value |
|-------|-------|
| Effort | M |
| Dependencies | None |

**Problem:** Extraction readiness needs explicit G5 RFCs/boundaries before splitting services.

**Evidence:** `docs/GOVERNANCE.md` G5; `docs/SERVICE_BOUNDARIES.md`.

**Scope:** RFC + boundary doc updates; no mandatory extraction in this task.

**Steps:** Draft extraction candidates; gates checklist; ADRs.

**Acceptance:** G5 checklist published for top candidate services.

**Test plan:** Doc review.

**Risks:** Premature extraction—docs only unless gates pass.

**Rollout:** Docs/RFC.

---

## C3 — HTTP API versioning policy

| Field | Value |
|-------|-------|
| Effort | M |
| Dependencies | None |

**Problem:** Events use `*.v1`; HTTP less uniformly versioned.

**Evidence:** Audit 8.4.

**Scope:** Policy + apply to new/changed endpoints; document deprecation.

**Steps:** Write policy; version prefixes or headers; update routes docs.

**Acceptance:** Written policy; at least pilot endpoints versioned.

**Test plan:** Contract tests for versioned paths.

**Risks:** Client churn—prefer additive.

**Rollout:** Policy then gradual.

---

## C4 — Decide ML platform keep/defer/remove

| Field | Value |
|-------|-------|
| Effort | S |
| Dependencies | None |
| Status | **Decided** |

**Decision:** **Keep scaffold** (`mlplatform/` package, migrations `036`–`038`, docs). **Defer** live banking/consumers.

**Acceptance:** Decision recorded here; C5/C6 marked Deferred.

**Test plan:** N/A.

**Rollout:** Docs-only when executed as commit if not already covered by this file.

---

## C5 — Activate ML feature banking pipeline — **DEFERRED**

| Field | Value |
|-------|-------|
| Effort | L |
| Dependencies | C4 |
| Status | **Deferred** (post-C4) |

Do not schedule until product explicitly re-opens live ML.

---

## C6 — Live ML consumer integration — **DEFERRED**

| Field | Value |
|-------|-------|
| Effort | L |
| Dependencies | C4, C5 |
| Status | **Deferred** (post-C4) |

Do not schedule until product explicitly re-opens live ML.

---

## C7 — Formal SLOs + error budgets

| Field | Value |
|-------|-------|
| Effort | M |
| Dependencies | None |

**Problem:** No formal SLOs/error budgets.

**Evidence:** Audit Phase C roadmap.

**Scope:** Define SLOs for API availability, outbox lag, crisis alert delivery; document error budgets.

**Steps:** Write `docs/SLO.md`; map to existing Prometheus rules; review cadence.

**Acceptance:** SLOs published and linked from observability docs.

**Test plan:** Doc + alert mapping review.

**Risks:** Unrealistic targets—start conservative.

**Rollout:** Docs + alert thresholds.

---

## C8 — Chaos/resilience testing

| Field | Value |
|-------|-------|
| Effort | L |
| Dependencies | C7 |

**Problem:** No chaos/multi-failure drills.

**Evidence:** Audit 8.2.

**Scope:** Scripted failure injection (Redis down, DB blip, outbox stall) against staging/compose.

**Steps:** Chaos scenarios; document runbook; optional CI job.

**Acceptance:** Runbook executed once in staging with notes.

**Test plan:** Manual chaos day + artifacts.

**Risks:** Staging breakage—isolate.

**Rollout:** Staging-only first.

---

## C9 — Multi-region readiness plan

| Field | Value |
|-------|-------|
| Effort | M |
| Dependencies | C7 |

**Problem:** Single-region assumptions.

**Evidence:** Audit Phase C.

**Scope:** Plan only: sessions, Redis, Postgres, object store, voice affinity.

**Steps:** ADR/plan doc; no mandatory multi-region deploy.

**Acceptance:** Readiness plan published with gaps and prerequisites.

**Test plan:** Architecture review.

**Risks:** Premature multi-region spend—plan-only.

**Rollout:** Docs.

---

## C10 — Voice-service Dockerfile + runtime

| Field | Value |
|-------|-------|
| Effort | M |
| Dependencies | A4 |

**Problem:** Voice service lacks production container story.

**Evidence:** Audit 8.5.

**Scope:** Dockerfile for `voice-service/`; compose service; health wired to B18 patterns.

**Steps:** Image build; compose; env docs; resource limits.

**Acceptance:** `docker compose build voice` (or equivalent) works; app can reach it in compose network.

**Test plan:** Compose smoke + TTS warmup.

**Risks:** Model/artifact size—document volume mounts.

**Rollout:** Optional profile in compose.

---

## Effort roll-up

| Phase | Tasks | Rough effort |
|-------|------:|--------------|
| A | 5 | Critical path weeks 1–4 |
| B | 20 | Weeks 2–6 (parallel) |
| C | 10 (C5/C6 deferred) | Weeks 5–12 |
| **Active** | **33** (+ 2 deferred) | ~8–12 weeks wall-clock with 3 streams |

Related product backlog (historical AUX-* items): [`docs/BACKLOG.md`](./BACKLOG.md).
