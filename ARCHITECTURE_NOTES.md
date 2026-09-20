> **Archived (Aug 2026):** Phase 3 merged the living module contract into [`ARCHITECTURE.md`](ARCHITECTURE.md). This file is a historical walk-through — verify claims against `ARCHITECTURE.md` and the repo before relying on them.

# Architecture notes (inventory snapshot)

Personal system-map snapshot as of **30 Aug 2026**. This is **not** a replacement for [`ARCHITECTURE.md`](ARCHITECTURE.md) (the module contract registry) or [`README.md`](README.md). It records what a walk of the repo actually showed: what runs, what each top-level folder *does*, and how a change in one place hits the rest of the codebase.

**Module-level notes** (same inventory format, deeper per product area):

| Module | Doc |
|--------|-----|
| Behavioral Learning | [docs/BEHAVIORAL_LEARNING_NOTES.md](docs/BEHAVIORAL_LEARNING_NOTES.md) — closed loop, pipeline, crisis coupling |
| Adaptive UI | [docs/ADAPTIVE_UI_NOTES.md](docs/ADAPTIVE_UI_NOTES.md) — state vector, UI contract, instructional gate |
| Playtime (play-comm) | [docs/PLAYTIME_NOTES.md](docs/PLAYTIME_NOTES.md) — My World, Quiet Mode, Fast Support, banned fields |

Workflow maps and ADRs remain in [docs/BEHAVIORAL_LEARNING.md](docs/BEHAVIORAL_LEARNING.md), [docs/INSTRUCTIONAL_SAFETY_LAYER.md](docs/INSTRUCTIONAL_SAFETY_LAYER.md), and [docs/PLAY_COMM_PRODUCTION_AUDIT.md](docs/PLAY_COMM_PRODUCTION_AUDIT.md).

---

## What this system actually does

AuXel (repo name HelpAccessible) is a **single Node process** serving a **React SPA** for two human roles plus a thin therapist view. A caregiver signs up, creates a child profile (theme, complexity, sensory prefs, which AAC board packs are enabled, voice consent), and optionally invites a therapist. The child uses `/child` as a full-screen tablet. The caregiver uses `/dashboard/*`. Almost every child-scoped write is gated by a hashed session cookie (`auxel_session`) and `assertOwnsChild` (the child’s `userId` must equal the session user). Linked therapists are a *partial* exception: routes that call `assertChildAccess(..., "read")` allow an active link and append `therapist_access_log`; tablet, instructional, and most behavior **GETs** still use `assertOwnsChild` and 403 therapists (Phase 3B input: [`docs/audit/API_AUTHZ_INVENTORY.md`](docs/audit/API_AUTHZ_INVENTORY.md)). You cannot “just add therapist” without touching AuthZ in every registrar.

The child tablet is the primary **event producer**. Talk renders AAC packs from `shared/communicationBoards/` as native tile grids. A tap speaks (browser Web Speech or proxied Coqui if enrolled) and POSTs a `tablet_events` row (`communication_tap` with `boardId`/`tileId`/`text`/`kind`). Mental Health *safety* tiles do not trust the client’s label: the server resolves tile kind from the registry and can fire `POST /api/crisis/child-signal`. Learn and Play on the tablet are *not* the same as the Learn & Play skill-tree product: tablet Learn/Play are assessment-driven prompts/games that emit `tablet_events` and adaptive events. The Learn & Play galaxy (`/play/*`, `/dashboard/learn-and-play`) is a second product surface that was mock-backed; in production it is **off** unless `ENABLE_LEARN_AND_PLAY=1`.

**Play-comm (My World = Playtime)** is an additive layer under those same flags: Quiet Palette shell, typed speech composer, **AAC shadow** row (`rankAacShadowSlots`, six slots — catalog in `shared/learn-and-play/play-comm/aac-shadow/`), Fast Support tray, Neutral Stop options, and client Quiet Mode. Compose tile-picker (Core 40 drawer, Continue draft chip) was removed per [ADR 006](docs/adr/006-play-comm-compose-removal.md). It must **not** call `storage.createBehaviorEvent`, must **not** emit `SENSORY_OVERLOAD_DETECTED` from Quiet Mode, and Stop must **not** auto-navigate to `/support`. New Fast Support ids POST to `/api/play-comm/events/functional-support` (Postgres). `POST /api/learn-and-play/functional-support-events` is 410. Spec “routes” are overlays on existing tablet/play UI — not a parallel Wouter tree.

**AAC extraction (merged, dual-run):** The full stack landed on `main` (PRs #117–#127, Aug 2026): **`aac-service`** (:4002), **`inference-service`** (:4003), reserved **`aac`** schema (migrations `052`–`054`), monolith proxy routes, and client cutover hooks. Child Tablet boards load from aac-service **through Node** `/api/aac/v1/*` when `VITE_AAC_VIA_SERVICE=1` / `AAC_VIA_SERVICE=1` (`requireAuth` + `assertChildAccess` on the proxy). Static [`shared/communicationBoards/`](shared/communicationBoards/) is the always-available fallback (offline-safe). **Caddy must not reverse-proxy `/api/aac/*` to `:4002`** — the sidecar has no user session. Tile reorder is confidence-gated via inference-service; aac-service applies reorder only when composite confidence ≥ threshold and preserves tier boundaries via pure `reorderTilesWithinTiers` in `@shared/aac-service`. Monolith dual-writes `public.tablet_events` → `aac.tablet_events` when `AAC_SCHEMA_DUAL_WRITE=1` ([ADR 008](docs/adr/008-aac-schema-dual-write.md)) — fail-closed in the same Postgres transaction. Parity checker: `npm run check:aac-dual-write-consistency` (skips exit 0 when shadow schema missing). **Do not drop `public.tablet_events`** until soak criteria in [docs/AAC_DUAL_RUN.md](docs/AAC_DUAL_RUN.md) pass.

Caregivers log **ABC** (`behavior_events`: antecedent, behavior, consequence, severity). Those rows, plus tablet events, feed a **deterministic TypeScript pipeline** in `shared/behavior/engine/` (window → match ~10 pattern IDs → score → infer → recommend → adverse check). No LLM ranks interventions. Recommendations appear on Overview; applying them appends `care_plan_items` and an `outcome_snapshots` row via `behaviorAuditService`. Completing an intervention writes `intervention_completions`. A parallel **adaptive** track (`shared/adaptive/` + `server/adaptiveEngine.ts`) event-sources a per-child UI contract (pace, choice count, landscape). Applying a landscape **must** go through instructional-safety `evaluate` then `commit`; `commit` is the only production writer of `instructional_decisions`. Crisis evaluation (`server/crisisEngine.ts`) is a third parallel path: pattern thresholds, recommendation neglect, caregiver SOS, child safety signal, with Mailgun email retries in-process.

Skill assessment (`/assessment`) scores six ABA domains into a support tier and complexity that **drive tablet UI and adaptive baseline**. Optional OpenAI `aiSummary` is stored on the assessment and rendered in Visit Packet — high-sensitivity derived text, not a diagnosis. Pronunciation overlays (normalize → Postgres exceptions → G2P) sit on the speak path. Mail (Mailgun/SMTP/Resend) is used for password reset OTP and crisis alerts.

Data lives in Postgres via Drizzle (`shared/schema.ts`, `shared/assessmentSchema.ts`) or `MemoryStorage` when `DATABASE_URL` is unset (banned in production). Optional Redis: sessions, API/auth rate limits, behavior-pipeline cache, outbox relay to Streams. Optional `voice-service` for cloned TTS. Optional `mlplatform` consumer is **not** in the request path. The production-readiness bar is still **private-beta**: FERPA/COPPA legal review unrecorded, retention live purge unsigned, backups untested.

**Blast radius of the monolith:** a change to `shared/schema.ts` or `shared/routes.ts` rebuilds the API contract, client types, contract JSON, and often a migration. A change to `assertOwnsChild` or session cookies hits every child-scoped route. A change to `commit.ts` or the instructional CI greps is a safety-gate change. A change to the AAC registry changes both what the child sees *and* what the server will accept as a tap — and, during dual-run, must stay consistent with `aac.boards` / catalog version bumps. A change to `@shared/aac-service` or inference OpenAPI schemas affects aac-service, inference-service, contract freeze, and Spectral lint jobs. A change to `shared/learn-and-play/play-comm/bannedFields.ts` (or its CI scripts) is a safety contract for play-comm event shapes. Enabling `VITE_AAC_VIA_SERVICE` without a healthy aac-service falls back to static boards (by design); enabling inference without a healthy inference-service yields deterministic tile order only.

---

## What each top-level folder actually does

### `client/` (~23k lines) — the only UI; it does not own truth

This is a Vite React app (`client/src/main.tsx` → `App.tsx` wouter routes). It is **not** a separate production process: in development Express mounts Vite middleware (`server/vite.ts`); in production the built files land in `dist/public` and Express serves them (`server/static.ts`). Aliases `@` → `client/src` and `@shared` → `shared` mean the browser **imports the same domain modules the server uses** (board registry, adaptive UI contract, learn-and-play scoring, password policy). That is why a Zod tweak in `shared/routes.ts` typechecks the dashboard fetchers.

**Child path.** `pages/child/ChildTablet.tsx` is the largest product surface: Talk (`TalkModePanel` + board tile grid), Learn (`LearnModePanel`, including the instructional learn-ladder UI), Play (`PlayModePanel` galaxy from *assessment* scores, not mock CCF snapshots). Hooks (`use-tablet-events`, `use-aac-boards` when `VITE_AAC_VIA_SERVICE=1`, `use-child-profile`, `use-adaptive-state`, `use-instructional-safety`) queue events in `localStorage` and flush to `/api/tablet/events` or aac-service `POST /v1/tablet-events` during cutover (`client/src/lib/aac/viaService.ts` decides path). `use-aac-boards` merges `tilesDeterministic` + `tilesRanked` from aac-service when via-service is on; otherwise it reads the static registry directly (same tile shapes). If the client emits a tap the registry would reject, the server 400s — the client cannot invent a safety tile. When `VITE_ENABLE_LEARN_AND_PLAY` is on, header Break/Stop and the Play-mode strip share play-comm Fast Support (`dispatchFastSupport`); Stop opens `NeutralStopOptions` only. `/play/*` uses `PlayLayout` → `PlayCommShell` (speech composer, AAC shadow row via `useAacShadow`, Quiet Mode toggle, Fast Support tray). Play-comm shadow ranking is deterministic (`rankAacShadowSlots` from `aac-shadow/`); server twin at `server/play-comm/shadowRank.ts` for golden parity.

**Caregiver path.** `pages/dashboard/*`: Overview (recs, KPIs, crisis banner, instructional review-queue card), Configuration (profile, boards, voice enroll, TTS, instructional coupling disclosure), ABC Log, session Logs, Voice Analytics, Adaptive Explainability (“why this changed”), Visit Packet, Diagnose (visit prep, not a diagnosis), Account (children, therapist invite), plus Learn & Play pages that are **feature-gated** (`isLearnAndPlayUiEnabled`). `DashboardLayout` hides the Learn & Play nav in production builds unless `VITE_ENABLE_LEARN_AND_PLAY` is set.

**Impact on the rest of the repo.** Client bugs that skip `assertOwnsChild` are still blocked server-side *if* the route uses it — but client-only consent (Learn & Play AI toggle in `localStorage`) is **not** a legal control. Tablet event shape is defined in `shared/schema` + `validateTabletEventPayload`; changing a tile in `shared/communicationBoards/` without updating the tablet will either 400 ingest or speak the wrong phrase. Adaptive *display* (choice count, Talk availability) is derived from the server UI contract; the client must not hide Talk locally. Learn & Play pages used to import `mockSnapshotsForChild`; that is now forbidden outside fixtures, so UI that still assumes a full skill tree will show empty L1 defaults when enabled. Play-comm Quiet Mode must merge with the adaptive UI contract at **maximum restrictiveness** and must never unmute what adaptive already muted.

### `server/` (~21k lines) — the trust boundary, the only process that writes

`server/index.ts` constructs Express: Helmet, path-aware JSON body limits (100kb default; large only on voice-enroll/sample), hashed-session middleware, `/health` (liveness, no I/O), `/ready` (Postgres ping if `DATABASE_URL`, Redis PING if `REDIS_URL`), then `registerRoutes`. Boot **exits** in production without HTTPS `PUBLIC_APP_URL`, `DATABASE_URL`, and `RECAPTCHA_SECRET_KEY`. The same process starts crons: expired session cleanup, 6-hour crisis sweep, failed crisis-email retry, transactional outbox relay (no-op without Redis).

`server/routes.ts` is the registrar list — the map of the HTTP surface:

- Auth (signup/login/logout/reset, captcha, argon2id)
- Child profiles
- Voice (sample upload, enroll, speak/stream proxy, pronunciation CRUD)
- Adaptive apply/history
- Session logs + tablet event ingest (+ AAC proxy always registered; AuthZ + flag inside the handler)
- AAC proxy routes (`registerAacProxyRoutes.ts`, `aacServiceClient.ts`) — public `/api/aac` is never a Caddy skip to `:4002`
- Behavior events, recommendations, care-plan apply, intervention complete, outcomes
- Assessment (+ optional LLM summary)
- Mail
- Learn & Play (404 `FEATURE_DISABLED` when flag off; `POST /functional-support-events` is 410 — play-comm Postgres owns writes)
- Instructional decisions / review queue
- Phase-4: therapist invite/link + crisis SOS / child-signal / health

**Storage** is a dual implementation behind `IStorage`: `DatabaseStorage` (Drizzle + SQL, `server/storage/db/*`) vs `MemoryStorage` (`server/storage/memory/*`). Tests use memory; production refuses memory. Adaptive transitions use `pg_advisory_xact_lock(childId)` so two tablet flushes cannot corrupt `adaptive_state_current`. Outbox rows are inserted in the same transaction as the originating event (`FOR UPDATE SKIP LOCKED` on relay). **Behavior storage** (`server/storage/db/behavior.ts`) owns tablet-event replace/ingest, idempotent completion keys, and fail-closed AAC dual-write via `aacDualWrite.ts` when `AAC_SCHEMA_DUAL_WRITE=1` and the `aac` schema exists — memory parity in `server/storage/memory/behavior.ts`.

**Engines that are not HTTP.** `adaptiveEngine.ts` reduces events and calls instructional `commit`. `behaviorPhase3.ts` runs the shared pipeline (optional Redis cache). `crisisEngine.ts` evaluates triggers and writes `crisis_events`. `journeyEngine.ts` updates learner journey / skill state. `voiceTtsProxy.ts` multipart-forwards to Python. `crisisAlerts.ts` + `crisisEmail.ts` talk to Mailgun.

**Impact.** Every new `/api` path that takes `childId` must call `assertOwnsChild` (write) or `assertChildAccess` (read); omitting it is an IDOR in a children’s-data app. Raising JSON limits globally would re-open the DoS hole we just closed. Moving a cron out of-process would require a worker image that does not exist yet. Changing `IStorage` means implementing **both** db and memory or tests/production diverge. Instructional writes outside `commit.ts` fail CI (`ci-instructional-decision-boundary.sh`).

### `shared/` (~18.5k lines) — isomorphic core; highest coupling in the repo

This folder is imported by **client and server**. It is the reason the monolith stays one package.

- **`schema.ts`**: Drizzle tables and Zod insert schemas — users, sessions, hashed reset tokens/OTPs, `child_profiles` (JSON communication board + `instructional_support`), `tablet_events`, `behavior_events`, care plan, completions, outcomes, crisis_*, adaptive_*, instructional_decisions / review_queue, voice_* events, pronunciation_overrides, outbox, mail, therapist invites/links, learner_profile, skill_*, retention policy rows. A column change here is a TypeScript change **and** usually a `migrations/*.sql` file.
- **`routes.ts`**: the HTTP contract — method, path, Zod input/output for every API the client is supposed to call. `scripts/generate-contracts.ts` emits the **enumerated** files listed in [`docs/SERVICE_CONTRACTS.md`](docs/SERVICE_CONTRACTS.md), not every `api.*` route.
- **`communicationBoards/`**: catalog, phrases, layouts, tap validator. Client render and server ingest **must** agree; crisis child-signal kinds are resolved here, not from the POST body.
- **`behavior/`**: pattern taxonomy, matchers, scoring, inference engine, intervention rules/catalog, care-plan patch, journey (function hypothesis is never `confirmed: true`), analytics. `server/behaviorPhase3.ts` is a thin adapter. Golden tests live here so ranking cannot silently change.
- **`adaptive/`**: event envelopes, reducer, policies, landscapes, UI contract (`communicate` always available). Policies must not read `interactionTolerance` (CI grep).
- **`instructional-safety/`**: candidates, `evaluate`, `commit` (only writer of applied decisions), strategy registry (**approved** rows with dual reviewers; CI fails draft on auto-apply paths), banned explanation strings, ML target denylist, learn ladder. Adaptive and behavior recs are supposed to pass through this gate, not filter themselves a second time.
- **`learn-and-play/`**: taxonomy, rubric, scoring indices (LPI/SDI/DCS/GR), quest/activity definitions, fixtures. Fixtures (`mockSnapshotsForChild`) are **test-only**; app code importing them fails `check:lap-mock-imports`. Subpackage **`play-comm/`**: Quiet Mode engine, **aac-shadow** catalog/ranking (`rankAacShadowSlots`), functional-support contexts/plans, `help_me_say_more`, repair actions, event schemas, and **banned scoring-field** guards (CI: `ci-no-play-comm-banned-fields.sh`). Play-comm must stay additive relative to `shared/behavior/**`.
- **`aac-service/`** (shared): Zod contracts, `reorderTilesWithinTiers`, `catalogVersion` helper — imported by aac-service process, monolith proxy, and client during cutover. Contract slice: `CONTRACTS_SLICE=aac` in `scripts/generate-contracts.ts`.
- **`inference-service/`** (shared): Zod predict request/response schemas — imported by inference-service and contract freeze. Slice: `CONTRACTS_SLICE=inference`.
- **`events/`**: outbox envelope schemas and stream keys consumed conceptually by mlplatform.
- **`passwordPolicy.ts`**, **`pronunciation/`**, **`sessionLogs/payload.ts`**, **`authSchema.ts`** (reserved auth-schema dual-write columns).

**Impact.** This is the blast radius. Rename a pattern ID → matchers, catalog, Overview copy, evidence map, engine inventory, CI. Add a landscape → instructional allowlist, Talk invariant tests, tablet UI. Relax `evaluate` → every auto-apply. Because the client imports shared, a server-only secret must never land here. Changing play-comm banned fields or Quiet Mode allowlists is a child-safety contract, not a cosmetic rename.

### `voice-service/` (~1.3k Python) — optional GPU/CPU sidecar; Node stays the policy layer

FastAPI app in `main.py`: `POST /synthesize` and `/synthesize/stream` take multipart text + speaker wav (or cached `enrollment_id`), run Coqui XTTS v2, return WAV / AUX1 framed stream. Enrollment averages clips into a latent cached on disk (`VOICE_EMBED_CACHE_DIR`). Health and Prometheus metrics are local to this process.

**Impact.** Node never loads Torch. `server/voiceTtsProxy.ts` + `registerVoiceRoutes.ts` own consent, `assertOwnsChild`, size limits, and telemetry (`voice_usage_events`). If this process is down, Talk falls back to browser TTS — by design. Changing the multipart contract without `shared/voiceServiceClient.ts` / proxy breaks Speak. Docker image is heavy (torch CPU wheels); it is **profile `voice`**, not default compose. Reference audio may also sit in S3/R2 or `uploads/` via `server/objectStore.ts` — deleting a child in Postgres without deleting objects is a privacy bug (retention still dry-run).

### `mlplatform/` (~900 Python) — offline training; inference via sidecar

Reserved Postgres schema (`migrations/036`–`038`: events_raw, feature_values, metadata). `etl/event_consumer.py` reads Redis Stream `auxel:events`. **AAC baseline:** time-decayed features (`feature_pipeline.py`), HMAC `child_id_hash`, hierarchical backoff, daily batch rematerialize (v1, ≤24h staleness), `eval_tile_baseline.py` + MLflow Staging gate (`registry.py`, ADR 005).

**Impact.** Instructional path still **forbids** `source: "ml"` in commit. **`inference-service`** serves predictions; aac-service applies reorder only when confidence ≥ threshold. Consumer on → second copy of children's events (FERPA scope).

### `aac-service/` (~400 TypeScript) — boards + tablet ingest (:4002)

Express sidecar: `GET /v1/boards` (dual-order response), idempotent `POST /v1/tablet-events` (`Idempotency-Key` header), `GET /v1/tablet-events` for listing. **No user session on native `/v1/*`.** OpenAPI v1 freeze + Spectral lint (`npm run aac:openapi:lint`). Inference client with circuit breaker — reorder applied only when confidence ≥ threshold. Public path is the monolith proxy (`server/routes/registerAacProxyRoutes.ts`) after session AuthZ. Postgres store reads/writes `aac` schema when present. Vitest: `npm run aac-service:test` / `npm test -- aac-service`. See [docs/AAC_CLIENT_FALLBACK.md](docs/AAC_CLIENT_FALLBACK.md), [docs/AAC_DUAL_RUN.md](docs/AAC_DUAL_RUN.md).

### `inference-service/` (~300 Python) — predict/tiles + predict/symbols (:4003)

FastAPI baseline model server: frequency + Markov predictions, composite confidence (ADR 005), in-process cache with catalog-version invalidation, strict candidate validation (never invent ids). Migration `051` grants reader role `auxel_inf_svc` on `mlplatform` feature tables. `/health`, `/ready` (model + feature store), `/metrics` Prometheus. pytest via `npm run inference:test` (uses `.venv-voice` or `INFERENCE_PYTHON`, `PYTHONPATH=..:.`). OpenAPI Spectral: `npm run inference:openapi:lint`. Models failing eval bars register `disabled`; deterministic order preserved. ADRs [005](docs/adr/005-aac-inference-confidence.md), [007](docs/adr/007-inference-service-reader.md).

### `docs/` (~3k markdown) — governance that CI actually enforces

Not decorative. `INSTRUCTIONAL_SAFETY_DATA.md` is the FERPA gate (legal review still “not recorded”). ADRs (auth dual-write, mlplatform schema, instructional decision). Runbooks for instructional halt / critical halt / pilot halt. `BEHAVIORAL_LEARNING.md` maps the closed loop; **module inventory snapshots:** `BEHAVIORAL_LEARNING_NOTES.md`, `ADAPTIVE_UI_NOTES.md`, `PLAYTIME_NOTES.md`. `SECURITY.md` / `OPERATIONS.md` / `REDIS.md` / `EVENTS.md` / `OBSERVABILITY.md` describe boot policy, probes, Alertmanager. `engine-behavior-inventory.md` is generated; `check:engine-inventory` fails on drift.

**Impact.** School deploy is blocked by a **sentence in a markdown file** plus process, not a feature flag. Privilege-guard scripts grep SQL for unauthorized GRANTs. If docs and code diverge, reviewers currently have no automated “doc is stale” check except inventory and contracts.

### `migrations/` (~1.3k SQL) — additive history the running app assumes

Lexical `001`–`054` (indexes, OTPs, voice events, mail, care plan, tablet/behavior events, therapist, crisis, pronunciation, outbox, adaptive v2, mlplatform schema, auth dual-write, instructional_decisions / support JSONB / review queue / pilot opt-in, retention policy seed, **inference reader `051`**, **aac schema `052`–`054`**). CI: `drizzle-kit push --force` for baseline then `psql` every file. Production must not use `push --force` as the migrate tool.

**Impact.** Skip a file → outbox insert throws, instructional persist throws, dual-write grants missing. `instructional_support` JSONB on `child_profiles` couples Configuration complexity to pace **and** choice floor — disclosed in UI because it is one knob, two effects. Auth dual-write (`039`) means users/sessions may exist in `public` and reserved `auth` schema; `check:auth-schema-drift` exists because those column sets can skew.

### `contracts/` (~1.5k JSON) — generated freeze of HTTP and events

`contracts/http/` and `contracts/events/` plus `contracts.drift.test.ts`. Runtime source of truth is Zod in `shared/`. JSON freeze is **only** the artifacts enumerated in [`docs/SERVICE_CONTRACTS.md`](docs/SERVICE_CONTRACTS.md) / `scripts/generate-contracts.ts`. Changing an unlisted `api.*` schema does **not** fail `contracts:check`.

### `deploy/` (~825 lines) — local observability shape, not a cloud account

Caddyfile + local TLS material, OTEL collector, Prometheus scrape/rules, Grafana dashboards, Tempo, Loki, **Alertmanager** default receiver `ops-webhook` → `http://127.0.0.1:9097/alert-sink` (placeholder; does not page a human until replaced). Compose binds most ports to `127.0.0.1`.

**Impact.** `/health` vs `/ready` must stay excluded from SPA fallback or Caddy/k8s probes get HTML — `npm run verify:routes` (`server/routing.test.ts`) asserts `/health` is `{ status: "ok" }` with no `checks`, `/ready` includes `checks`, and `/api` is JSON 404. Alert rules on OTEL metric names can be wrong until first live scrape. This folder does **not** provision Neon/S3/Mailgun; those are env vars. Treating compose as “production” would expose `LISTEN_HOST=0.0.0.0` + `ALLOW_PUBLIC_BIND=1` on the app profile.

### `scripts/` + `script/` — CI teeth vs the production bundle

`scripts/` is bash/tsx guards: instructional all-in-one, no banned pace/load identifiers, no permission-log name collision with `adaptive_events`, no interactionTolerance policies, LAP mock-import allowlist (now empty), privilege GRANT guard, auth schema drift, AAC dual-write consistency (`check-aac-dual-write-consistency.ts`), retention **dry-run** (no deletes), engine inventory generator, contract generation with slice (`CONTRACTS_SLICE=all|aac|inference`), local PR CI mirror (`run-pr-ci-local.sh`), inference pytest wrapper (`run-inference-pytest.sh`), `start-voice-service.sh`. `script/build.ts` is the **only** production packager: Vite → `dist/public`, esbuild → `dist/index.cjs` + `dist/instrumentation.cjs`.

**Impact.** If a safety script is not in `.github/workflows/ci.yml`, it can be skipped on PRs (instructional-all is now a job; GitHub “required check” is still a branch-protection click). `retention-dry-run.ts` is why deletion is not production-ready. Changing `script/build.ts` allowlists can drop a runtime dependency from the bundle and crash boot.

### `auth-service/` — verify-only runtime + OpenAPI freeze

OpenAPI 3 for login/logout/session verify, password reset, therapist invites. Spectral lint + baseline diff in npm scripts. Runtime (Phase 1) implements `GET /health`, `GET /ready`, and `POST /v1/session/verify` only. The monolith remains session write owner. Session verification in the Node process is feature-flagged (`AUTH_VERIFY_VIA_SERVICE`, default off). ADR-002 dual-write stays inside the monolith; ADR-003 authorizes SELECT-only reads of `auth.users` / `auth.sessions` by `auxel_auth_svc`.

**Impact.** Enabling `AUTH_VERIFY_VIA_SERVICE` without a healthy auth-service yields **503** on `requireAuth` routes (not mass 401). Cookie remains `auxel_session`. Isolation script `ci-auth-no-lap-import.sh` exists so the service cannot import Learn & Play.

### Rollout gates (verify via service)

Enable in development/staging first. Production only after ADR-002 consistency checker reports zero divergence for 48h. Rollback: set `AUTH_VERIFY_VIA_SERVICE=false`. Keep the flag through a 7-day soak; local-read removal is a separate follow-up.

| Gate | Threshold | Rollback |
|------|-----------|----------|
| Verify upstream error rate | < 0.1% over 1h | Disable flag |
| p99 verify latency | < 50ms added vs staging baseline | Disable flag |
| Contract validation failures | 0 in 24h | Disable flag + fix client/service |
| Dual-write consistency | `npm run check:auth-dual-write-consistency` zero divergence 48h | Do not enable prod |

### `test/` (~666 lines here; most tests are colocated)

Vitest configs for system (behavior closed-loop against Postgres), stress (50k iterations), load (k6-ish), property. `test/setup.ts` is MSW + env for the unit suite (~3400 tests under client/server/shared).

**Impact.** `ci.yml` runs `npm test` only. `ci-deep.yml` (main/nightly) runs system + auth dual-write integration. A regression in crisis or adaptive that is only covered in system tests can merge on a PR. Stress is not a prod SLO.

### `.github/` — what actually blocks merge

`ci.yml`: tsc, unit tests, schema-drift, contracts, privilege-guard, lap-mock-import-guard, **instructional-safety**, migration-validate (Postgres 15 service). `ci-deep.yml` is not required on PRs. `auth-service-openapi.yml` lints the freeze.

**Impact.** Branch protection must list job name `instructional-safety` as required or the YAML job is advisory. `drizzle-kit push --force` in migration-validate is a CI convenience, not a prod migrate command. Separate workflows lint aac-service and inference-service OpenAPI (`aac-service-openapi.yml`, `inference-service-ci.yml`); contract slices in `generate-contracts.ts` allow stacked PRs to freeze only the slice they own.

### `attached_assets/` and `uploads/`

`attached_assets` is Vite `@assets` (design dumps). `uploads/` is the local disk backend for `objectStore.ts` when `OBJECT_STORE_BUCKET` is unset — voice reference clips can land here. **Impact:** gitignore this; do not treat it as durable or multi-replica; child-delete must eventually unlink objects in S3/R2 *and* this directory.

---

## Line counts

### Unfiltered `cloc .` (do not trust for product size)

This counted **`.venv` and `.venv-voice`**. Python here is mostly third-party.

```
github.com/AlDanial/cloc v 2.06  T=86.90 s
Python ~6.8M  |  TypeScript 63,614  |  SUM ~10.3M code lines across 36,520 files
```

### Source-only `cloc` (product directories, venvs excluded)

```
TypeScript 63,366 | Markdown 3,204 | JSON 2,056 | Python 1,869 | SQL 1,245
SUM: 721 files, 73,818 code lines
```

**Biggest directories by code lines**

| Directory | Code lines | Dominant language |
|-----------|----------:|-------------------|
| `client/` | 22,924 | TypeScript |
| `server/` | 21,119 | TypeScript |
| `shared/` | 18,467 | TypeScript |
| `docs/` | 3,066 | Markdown |
| `contracts/` | 1,452 | JSON |
| `migrations/` | 1,260 | SQL |
| `voice-service/` | 1,259 | Python |
| `scripts/` | 1,154 | TypeScript / shell |
| `mlplatform/` | 900 | Python |
| `aac-service/` | ~400 | TypeScript |
| `inference-service/` | ~300 | Python |
| `deploy/` | 825 | JSON / YAML |
| `test/` | 666 | TypeScript |
| `auth-service/` | 658 | YAML |

The three TypeScript trees (`client` + `server` + `shared`) are ~85% of product code. That is why “isomorphic shared” is both the maintainability win and the coupling hazard.

---

## Directory tree (product folders, 2–3 levels)

Caches, `node_modules`, `.venv*`, `dist`, `uploads`, and `attached_assets` omitted.

```
.
├── .github/
│   ├── PULL_REQUEST_TEMPLATE/
│   └── workflows/
├── aac-service/
│   ├── src/
│   └── tests/
├── auth-service/
│   └── openapi/
├── client/
│   ├── public/
│   │   ├── assets/
│   │   └── boards/
│   └── src/
│       ├── components/
│       ├── hooks/
│       ├── lib/
│       ├── pages/
│       └── services/
├── contracts/
│   ├── events/
│   └── http/
├── deploy/
│   ├── caddy/
│   ├── certs/
│   └── observability/
├── docs/
│   ├── adr/
│   ├── runbooks/
│   └── samples/
├── inference-service/
│   └── tests/
├── migrations/
├── mlplatform/
│   ├── etl/
│   ├── feast_repo/
│   ├── mlflow/
│   ├── monitoring/
│   └── scripts/
├── script/
├── scripts/
├── server/
│   ├── events/
│   ├── mail/
│   ├── observability/
│   ├── routes/
│   ├── security/
│   └── storage/
│       ├── db/
│       └── memory/
├── shared/
│   ├── aac-service/
│   ├── adaptive/
│   ├── behavior/
│   ├── communicationBoards/
│   ├── inference-service/
│   ├── instructional-safety/
│   └── learn-and-play/
├── test/
│   ├── load/
│   ├── stress/
│   └── system/
└── voice-service/
    └── tests/
```

---

## Real entry points

Test-only `app.listen(0)` omitted.

| Process | How it is started | Role |
|---------|-------------------|------|
| **Node monolith** | **Dev:** `npm run dev` → `tsx --import ./server/instrumentation.ts --env-file=.env server/index.ts`. **Prod:** `npm start` → `node --import ./dist/instrumentation.cjs --env-file=.env dist/index.cjs`. **Docker:** `CMD node --import ./dist/instrumentation.cjs dist/index.cjs`. | API + SPA + crons. Listen: `server/index.ts`. |
| **React SPA** | Not a separate process. Dev: Vite via `server/vite.ts`. Prod: `dist/public` via `server/static.ts`. Entry: `client/src/main.tsx`. | Tablet + dashboard. |
| **Voice worker** | `./scripts/start-voice-service.sh` or `uvicorn main:app --host 127.0.0.1 --port 8080`. Compose profile `voice`. | Coqui XTTS. |
| **Auth service** | `cd auth-service && npm run dev` (default `127.0.0.1:4001`). | Verify-only: `/health`, `/ready`, `POST /v1/session/verify`. |
| **AAC service** | `cd aac-service && npm run dev` (default `127.0.0.1:4002`). Compose profile `aac`. | Boards + tablet-event ingest; optional inference reorder. |
| **Inference service** | `cd inference-service && uvicorn main:app --host 127.0.0.1 --port 4003` (or `npm run inference:test` for pytest). Compose profile `inference`. | Tile/symbol predictions; mlplatform reader. |
| **Compose sidecars** | `docker compose up -d` redis/caddy/otel/prometheus/grafana/alertmanager/tempo/loki. | Infra. |

**Optional:** `auth-service/` (verify-only; traffic only when `AUTH_VERIFY_VIA_SERVICE=true`). **Build-only:** `script/build.ts`.

---

## How the application is started

### Development

```bash
cp .env.example .env
npm install
npm run db:push
npm run dev                 # http://localhost:3000 — API + Vite
# optional:
./scripts/start-voice-service.sh
cd aac-service && npm run dev          # :4002 when testing VITE_AAC_VIA_SERVICE
cd inference-service && uvicorn main:app --host 127.0.0.1 --port 4003
docker compose up -d redis
```

### Production

```bash
npm start
# or docker compose --profile app up -d app
curl -sS http://127.0.0.1:3000/health   # process up
curl -sS http://127.0.0.1:3000/ready    # Postgres + optional Redis
```

Production **exits** without `PUBLIC_APP_URL=https://…`, `DATABASE_URL`, and `RECAPTCHA_SECRET_KEY`. Learn & Play stays off unless `ENABLE_LEARN_AND_PLAY=1` and `VITE_ENABLE_LEARN_AND_PLAY=true`.

---

## Coupling map (what a change actually hits)

```text
Child tablet tap
  → shared/communicationBoards (validate)
  → POST /api/tablet/events (assertOwnsChild)
  → tablet_events (+ aac.tablet_events when AAC_SCHEMA_DUAL_WRITE=1, same txn)
  → outbox communication_tap.logged.v1
  → optional crisis child-signal
  → optional adaptiveEngine → instructional commit → instructional_decisions
  → behavior pipeline on read (Overview recs)

AAC via-service cutover (VITE_AAC_VIA_SERVICE=1)
  → use-aac-boards → GET /v1/boards (tilesDeterministic + tilesRanked)
  → optional inference-service predict/tiles → reorderTilesWithinTiers
  → tap may also POST aac-service /v1/tablet-events (Idempotency-Key)
  → npm run check:aac-dual-write-consistency (parity soak)

Play-comm Fast Support / Stop (L&P UI on)
  → dispatchFastSupport
  → mapped → onLearnerSupport / adaptive BREAK|STOP
  → new ids → POST /api/play-comm/events/functional-support (not behavior_events)
  → Stop → resting + NeutralStopOptions (never auto /support)
  → Quiet Mode → client CSS overlay only (never SENSORY_OVERLOAD_DETECTED)
  → AAC shadow row → rankAacShadowSlots (deterministic, shared/server golden)

ABC log
  → behavior_events + outbox
  → best-effort adaptive + crisis evaluate
  → GET recommendations → shared/behavior/engine
  → apply → care_plan_items + outcome_snapshots

Speak
  → pronunciation prepare
  → voiceTtsProxy or Web Speech
  → voice_usage_events
```

---

## Open questions

- Where does a real environment run, and with how many app replicas (Redis becomes mandatory >1)?
- Has the **AAC extraction stack** been soak-tested in staging with `AAC_SCHEMA_DUAL_WRITE=1` and zero parity drift for 48h+?
- Has `mlplatform` or `auth-service` ever received production traffic?
- Backups/PITR: enabled? last restore drill?
- Who receives Alertmanager after replacing `http://127.0.0.1:9097/alert-sink`?
