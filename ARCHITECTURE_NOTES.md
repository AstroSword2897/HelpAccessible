> **Refreshed (Oct 2026):** Phase 3 merged the living module contract into [`ARCHITECTURE.md`](ARCHITECTURE.md). This file remains a walk-through snapshot (now of `dev` at `79e651c`) — verify claims against `ARCHITECTURE.md` and the repo before relying on them.

# Architecture notes (inventory snapshot)

Personal system-map snapshot as of **19 Oct 2026** (branch `dev`, commit `79e651c`; first taken 30 Aug 2026). This is **not** a replacement for [`ARCHITECTURE.md`](ARCHITECTURE.md) (the module contract registry) or [`README.md`](README.md). It records what a walk of the repo actually showed: what runs, what each top-level folder *does*, and how a change in one place hits the rest of the codebase.

**Module-level notes** (same inventory format, deeper per product area):

| Module | Doc |
|--------|-----|
| Behavioral Learning | [docs/BEHAVIORAL_LEARNING_NOTES.md](docs/BEHAVIORAL_LEARNING_NOTES.md) — closed loop, pipeline, crisis coupling |
| Adaptive UI | [docs/ADAPTIVE_UI_NOTES.md](docs/ADAPTIVE_UI_NOTES.md) — state vector, UI contract, instructional gate |
| Playtime (play-comm) | [docs/PLAYTIME_NOTES.md](docs/PLAYTIME_NOTES.md) — My World, Quiet Mode, Fast Support, banned fields |

Workflow maps and ADRs remain in [docs/BEHAVIORAL_LEARNING.md](docs/BEHAVIORAL_LEARNING.md), [docs/INSTRUCTIONAL_SAFETY_LAYER.md](docs/INSTRUCTIONAL_SAFETY_LAYER.md), and [docs/PLAY_COMM_PRODUCTION_AUDIT.md](docs/PLAY_COMM_PRODUCTION_AUDIT.md).

---

## What this system actually does

AuXel (repo name HelpAccessible) is a **single Node monolith** serving a **React SPA** for two human roles plus a thin therapist view, with optional sidecars (auth, aac, assessment, inference, voice) that the monolith fronts. A caregiver signs up, creates a child profile (theme, complexity, sensory prefs, which AAC board packs are enabled, voice consent), and optionally invites a therapist. The child uses `/child` as a full-screen tablet; a caregiver PIN locks the session into **child mode** (`child_mode_locks`), and `server/security/childModeGate.ts` then denies every `/api` call not on a fail-closed allowlist. The caregiver uses `/dashboard/*`. Almost every child-scoped write is gated by a hashed session cookie (`auxel_session`) and `assertOwnsChild` (the child’s `userId` must equal the session user). Linked therapists are a *partial* exception: some crisis/phase-4 routes use `assertTherapistAccessToChild`; tablet, instructional, and most behavior routes still 403 them. That split is load-bearing: you cannot “just add therapist” without touching authz in every registrar.

The child tablet is the primary **event producer**. Talk renders AAC packs from `shared/communicationBoards/` as native tile grids. A tap speaks (browser Web Speech or proxied Coqui if enrolled) and POSTs a `tablet_events` row (`communication_tap` with `boardId`/`tileId`/`text`/`kind`). Mental Health *safety* tiles do not trust the client’s label: the server resolves tile kind from the registry and can fire `POST /api/crisis/child-signal`. Learn and Play on the tablet are *not* the same as the Learn & Play skill-tree product: tablet Learn/Play are assessment-driven prompts/games that emit `tablet_events` and adaptive events. The Learn & Play galaxy (`/play/*`, `/dashboard/learn-and-play`) is a second product surface; in production it is **off** unless `ENABLE_LEARN_AND_PLAY=1`, and the V1 release keeps it off (Playtime, Learn and routines are out of V1 scope).

**Play-comm (My World = Playtime)** is an additive layer under those same flags: Quiet Palette shell, typed speech composer, **AAC shadow** row (`rankAacShadowSlots`, six slots — catalog in `shared/learn-and-play/play-comm/aac-shadow/`), Fast Support tray, Neutral Stop options, and client Quiet Mode. Compose tile-picker (Core 40 drawer, Continue draft chip) was removed per [ADR 006](docs/adr/006-play-comm-compose-removal.md). It must **not** call `storage.createBehaviorEvent`, must **not** emit `SENSORY_OVERLOAD_DETECTED` from Quiet Mode, and Stop must **not** auto-navigate to `/support`. New Fast Support ids POST to `/api/play-comm/events/functional-support` (Postgres). `POST /api/learn-and-play/functional-support-events` is 410. Spec “routes” are overlays on existing tablet/play UI — not a parallel Wouter tree.

**AAC extraction (merged, dual-run):** The full stack landed on `main` (PRs #117–#127, Aug 2026): **`aac-service`** (:4002), **`inference-service`** (:4003), reserved **`aac`** schema (migrations `052`–`054`), monolith proxy routes, and client cutover hooks. Child Tablet boards can load from aac-service when `VITE_AAC_VIA_SERVICE=1` / `AAC_VIA_SERVICE=1`, with static [`shared/communicationBoards/`](shared/communicationBoards/) as the always-available fallback (offline-safe). Tile reorder is confidence-gated via inference-service; aac-service applies reorder only when composite confidence ≥ threshold and preserves tier boundaries via pure `reorderTilesWithinTiers` in `@shared/aac-service`. Monolith dual-writes `public.tablet_events` → `aac.tablet_events` when `AAC_SCHEMA_DUAL_WRITE=1` ([ADR 008](docs/adr/008-aac-schema-dual-write.md)) — fail-closed in the same Postgres transaction. Parity checker: `npm run check:aac-dual-write-consistency` (skips exit 0 when shadow schema missing). **Do not drop `public.tablet_events`** until soak criteria in [docs/AAC_DUAL_RUN.md](docs/AAC_DUAL_RUN.md) pass.

Caregivers log **ABC** (`behavior_events`: antecedent, behavior, consequence, severity). Those rows, plus tablet events, feed a **deterministic TypeScript pipeline** in `shared/behavior/engine/` (window → match ~10 pattern IDs → score → infer → recommend → adverse check). No LLM ranks interventions. Recommendations appear on Overview; applying them appends `care_plan_items` and an `outcome_snapshots` row via `behaviorAuditService`. Completing an intervention writes `intervention_completions`. A parallel **adaptive** track (`shared/adaptive/` + `server/adaptiveEngine.ts`) event-sources a per-child UI contract (pace, choice count, landscape). Applying a landscape **must** go through instructional-safety `evaluate` then `commit`; `commit` is the only production writer of `instructional_decisions`. Crisis evaluation (`server/crisisEngine.ts`) is a third parallel path: pattern thresholds, recommendation neglect, caregiver SOS, child safety signal, with Mailgun email retries in-process.

Skill assessment (`/assessment`) scores six ABA domains into a support tier and complexity that **drive tablet UI and adaptive baseline**. Optional OpenAI `aiSummary` is stored on the assessment and rendered in Visit Packet — high-sensitivity derived text, not a diagnosis. Pronunciation overlays (normalize → Postgres exceptions → G2P) sit on the speak path. Mail (Mailgun/SMTP/Resend) is used for password reset OTP and crisis alerts.

Data lives in Postgres via Drizzle (`shared/schema.ts`, `shared/assessmentSchema.ts`; assessment tables moved to an `assessment` schema in `060`) or `MemoryStorage` when `DATABASE_URL` is unset (banned in production). Redis is **required in production** (behavior rate limits fail closed without it) and also backs sessions, the behavior-pipeline cache and the outbox relay to Streams. Optional `voice-service` for cloned TTS. Optional `mlplatform` consumer is **not** in the request path. The production-readiness bar is still **private-beta**: FERPA/COPPA legal review unrecorded, retention live purge unsigned, backups and restore not drilled outside CI, no cloud environment provisioned (Postgres runs locally).

**Release controls added since August.** A feature registry (`shared/featureRegistry.ts`: `learnAndPlay`, five `lap*` flags, `assessmentAiAnalysis`) resolves every flag the same way on client and server; production is on only when explicitly set, and an invalid value is off. `npm run release:manifest -- --expect release/v1.0.features.json` checks a build against the approved V1 values, and `/health` carries the build stamp (`server/release.ts`). Account deletion (`server/accountDeletion/`) removes a family's rows from every classified table (a system test fails on any unclassified table) and retries stored-object deletes from `pending_object_deletions`. Synthetic monitoring (`server/synthetics/`, `test/synthetics/catalog/`, 29 journeys) leases flagged accounts through `/internal/synthetics/*`, only with `SYNTHETICS_ENABLED` and a shared secret.

**Blast radius of the monolith:** a change to `CHILD_MODE_ALLOWED_ROUTES` decides what a locked tablet may call; a new table must be classified in `server/accountDeletion/childDataTables.ts` or the deletion drift test fails. A change to `shared/schema.ts` or `shared/routes.ts` rebuilds the API contract, client types, contract JSON, and often a migration. A change to `assertOwnsChild` or session cookies hits every child-scoped route. A change to `commit.ts` or the instructional CI greps is a safety-gate change. A change to the AAC registry changes both what the child sees *and* what the server will accept as a tap — and, during dual-run, must stay consistent with `aac.boards` / catalog version bumps. A change to `@shared/aac-service` or inference OpenAPI schemas affects aac-service, inference-service, contract freeze, and Spectral lint jobs. A change to `shared/learn-and-play/play-comm/bannedFields.ts` (or its CI scripts) is a safety contract for play-comm event shapes. Enabling `VITE_AAC_VIA_SERVICE` without a healthy aac-service falls back to static boards (by design); enabling inference without a healthy inference-service yields deterministic tile order only.

---

## What each top-level folder actually does

### `client/` (~23k lines) — the only UI; it does not own truth

This is a Vite React app (`client/src/main.tsx` → `App.tsx` wouter routes). It is **not** a separate production process: in development Express mounts Vite middleware (`server/vite.ts`); in production the built files land in `dist/public` and Express serves them (`server/static.ts`). Aliases `@` → `client/src` and `@shared` → `shared` mean the browser **imports the same domain modules the server uses** (board registry, adaptive UI contract, learn-and-play scoring, password policy). That is why a Zod tweak in `shared/routes.ts` typechecks the dashboard fetchers.

**Child path.** `pages/child/ChildTablet.tsx` is the largest product surface: Talk (`TalkModePanel` + board tile grid), Learn (`LearnModePanel`, including the instructional learn-ladder UI), Play (`PlayModePanel` galaxy from *assessment* scores, not mock CCF snapshots). Hooks (`use-tablet-events`, `use-aac-boards` when `VITE_AAC_VIA_SERVICE=1`, `use-child-profile`, `use-adaptive-state`, `use-instructional-safety`) queue events in `localStorage` and flush to `/api/tablet/events` or aac-service `POST /v1/tablet-events` during cutover (`client/src/lib/aac/viaService.ts` decides path). `use-aac-boards` merges `tilesDeterministic` + `tilesRanked` from aac-service when via-service is on; otherwise it reads the static registry directly (same tile shapes). If the client emits a tap the registry would reject, the server 400s — the client cannot invent a safety tile. When `VITE_ENABLE_LEARN_AND_PLAY` is on, header Break/Stop and the Play-mode strip share play-comm Fast Support (`dispatchFastSupport`); Stop opens `NeutralStopOptions` only. `/play/*` uses `PlayLayout` → `PlayCommShell` (speech composer, AAC shadow row via `useAacShadow`, Quiet Mode toggle, Fast Support tray). Play-comm shadow ranking is deterministic (`rankAacShadowSlots` from `aac-shadow/`); server twin at `server/play-comm/shadowRank.ts` for golden parity.

**Caregiver path.** `pages/dashboard/*`: Overview (recs, KPIs, crisis banner, instructional review-queue card), Configuration (profile, boards, voice enroll, TTS, instructional coupling disclosure), ABC Log, session Logs, Voice Analytics, Adaptive Explainability (“why this changed”), Visit Packet, Diagnose (visit prep, not a diagnosis), Account (children, therapist invite), Therapist accept + read-only Therapist dashboard, Test Inbox (non-production mail sink), Routine editor, plus Learn & Play pages that are **feature-gated** (`isLearnAndPlayUiEnabled`). `DashboardLayout` hides the Learn & Play nav in production builds unless `VITE_ENABLE_LEARN_AND_PLAY` is set.

**Impact on the rest of the repo.** Client bugs that skip `assertOwnsChild` are still blocked server-side *if* the route uses it — but client-only consent (Learn & Play AI toggle in `localStorage`) is **not** a legal control. Tablet event shape is defined in `shared/schema` + `validateTabletEventPayload`; changing a tile in `shared/communicationBoards/` without updating the tablet will either 400 ingest or speak the wrong phrase. Adaptive *display* (choice count, Talk availability) is derived from the server UI contract; the client must not hide Talk locally. Learn & Play pages used to import `mockSnapshotsForChild`; that is now forbidden outside fixtures, so UI that still assumes a full skill tree will show empty L1 defaults when enabled. Play-comm Quiet Mode must merge with the adaptive UI contract at **maximum restrictiveness** and must never unmute what adaptive already muted.

### `server/` (~21k lines) — the trust boundary, the only process that writes

`server/index.ts` constructs Express: Helmet, request context, path-aware JSON body limits (100kb default; large only on voice-enroll/sample), then `registerRoutes`, which mounts hashed-session middleware, an `/api` rate limit and the child-mode gate before every registrar. `/health` is liveness (no I/O, build stamp); `/ready` pings Postgres and Redis and answers 503 once shutdown starts (`server/gracefulShutdown.ts` drains in-flight requests on SIGTERM). Boot **exits** in production unless every startup policy passes: HTTPS `PUBLIC_APP_URL` and listen host (transport), `DATABASE_URL` (storage), `REDIS_URL`, `OBJECT_STORE_BUCKET`, `RECAPTCHA_SECRET_KEY`, a non-default `TELEMETRY_HASH_SECRET`, and URL + service token for each of auth/aac/assessment when its via-service flag is on; the synthetics policy runs after the database check. The same process starts crons: hourly expired-session and apply-idempotency cleanup, crisis sweep (at boot outside development, then every 6 h), crisis-email retry every 5 min, hourly pending-object-deletion sweep, transactional outbox relay (no-op without Redis).

`server/routes.ts` is the registrar list — the map of the HTTP surface:

- Auth (signup/login/logout/reset, captcha, argon2id)
- Child mode (PIN lock/unlock) and parental controls (screen time)
- Child profiles
- Voice (sample upload, enroll, speak/stream proxy, pronunciation CRUD)
- Adaptive apply/history
- Session logs + tablet event ingest (+ optional aac proxy)
- AAC proxy routes when `AAC_VIA_SERVICE=1` (`registerAacProxyRoutes.ts`, `aacServiceClient.ts`)
- Behavior events, recommendations, care-plan apply, intervention complete, outcomes
- Assessment (+ optional LLM summary), or a proxy to assessment-service when `ASSESSMENT_VIA_SERVICE=1`
- Mail
- Playtime session / settings / world state, Learn & Play, play-comm (Learn & Play returns 404 `FEATURE_DISABLED` when the flag is off; `POST /functional-support-events` is 410 — play-comm Postgres owns writes)
- Instructional decisions / review queue
- Synthetic monitoring (`/internal/synthetics/*`, off unless enabled)
- Phase-4: therapist invite/link + crisis SOS / child-signal / health

**Storage** is a dual implementation behind `IStorage`: `DatabaseStorage` (Drizzle + SQL, `server/storage/db/*`) vs `MemoryStorage` (`server/storage/memory/*`). Tests use memory; production refuses memory. Adaptive transitions use `pg_advisory_xact_lock(childId)` so two tablet flushes cannot corrupt `adaptive_state_current`. Outbox rows are inserted in the same transaction as the originating event (`FOR UPDATE SKIP LOCKED` on relay). **Behavior storage** (`server/storage/db/behavior.ts`) owns tablet-event replace/ingest, idempotent completion keys, and fail-closed AAC dual-write via `aacDualWrite.ts` when `AAC_SCHEMA_DUAL_WRITE=1` and the `aac` schema exists — memory parity in `server/storage/memory/behavior.ts`.

**Engines that are not HTTP.** `adaptiveEngine.ts` reduces events and calls instructional `commit`. `behaviorPhase3.ts` runs the shared pipeline (optional Redis cache). `crisisEngine.ts` evaluates triggers and writes `crisis_events`. `journeyEngine.ts` updates learner journey / skill state. `voiceTtsProxy.ts` multipart-forwards to Python. `crisisAlerts.ts` + `crisisEmail.ts` talk to Mailgun.

**Impact.** Every new `/api` path that takes `childId` must call `assertOwnsChild` (write) or `assertChildAccess` (read); omitting it is an IDOR in a children’s-data app. A new route is denied in child mode until it is added to the allowlist (safe by default). Raising JSON limits globally would re-open the DoS hole we just closed. Moving a cron out of-process would require a worker image that does not exist yet. Changing `IStorage` means implementing **both** db and memory or tests/production diverge. Instructional writes outside `commit.ts` fail CI (`ci-instructional-decision-boundary.sh`).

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
- **`assessment/`**, **`auth-service/`**: assessment item bank and scoring contracts; auth-service request/response schemas.
- **`service-auth/`**: the boot rule every child-data sidecar shares (no service token → refuse to start, except loopback local development).
- **`synthetics/`**: reserved synthetic mailbox domain and helpers.
- **`featureRegistry.ts`**, **`releaseManifest.ts`**: release flags and the manifest the V1 build is checked against.
- **`events/`**: outbox envelope schemas and stream keys consumed conceptually by mlplatform.
- **`passwordPolicy.ts`**, **`pronunciation/`**, **`sessionLogs/payload.ts`**, **`authSchema.ts`** (reserved auth-schema dual-write columns).

**Impact.** This is the blast radius. Rename a pattern ID → matchers, catalog, Overview copy, evidence map, engine inventory, CI. Add a landscape → instructional allowlist, Talk invariant tests, tablet UI. Relax `evaluate` → every auto-apply. Because the client imports shared, a server-only secret must never land here. Changing play-comm banned fields or Quiet Mode allowlists is a child-safety contract, not a cosmetic rename.

### `voice-service/` (~1.3k Python) — optional GPU/CPU sidecar; Node stays the policy layer

FastAPI app in `main.py`: `POST /synthesize` and `/synthesize/stream` take multipart text + speaker wav (or cached `enrollment_id`), run Coqui XTTS v2, return WAV / AUX1 framed stream. `/enroll`, `/enrollments/handle` and `/warmup` complete the surface; every POST requires the service token. Enrollment averages clips into a latent cached on disk (`VOICE_EMBED_CACHE_DIR`). Health and Prometheus metrics are local to this process.

**Impact.** Node never loads Torch. `server/voiceTtsProxy.ts` + `registerVoiceRoutes.ts` own consent, `assertOwnsChild`, size limits, and telemetry (`voice_usage_events`). If this process is down, Talk falls back to browser TTS — by design. Changing the multipart contract without `shared/voiceServiceClient.ts` / proxy breaks Speak. Docker image is heavy (torch CPU wheels); it is **profile `voice`**, not default compose. Reference audio may also sit in S3/R2 or `uploads/` via `server/objectStore.ts`; account deletion now removes the objects too, retrying failures from `pending_object_deletions` (retention live purge is still dry-run).

### `mlplatform/` (~900 Python) — offline training; inference via sidecar

Reserved Postgres schema (`migrations/036`–`038`: events_raw, feature_values, metadata). `etl/event_consumer.py` reads Redis Stream `auxel:events`. **AAC baseline:** time-decayed features (`feature_pipeline.py`), HMAC `child_id_hash`, hierarchical backoff, daily batch rematerialize (v1, ≤24h staleness), `eval_tile_baseline.py` + MLflow Staging gate (`registry.py`, ADR 005).

**Impact.** Instructional path still **forbids** `source: "ml"` in commit. **`inference-service`** serves predictions; aac-service applies reorder only when confidence ≥ threshold. Consumer on → second copy of children's events (FERPA scope).

### `aac-service/` (~400 TypeScript) — boards + tablet ingest (:4002)

Express sidecar (refuses to start without `AAC_SERVICE_TOKEN` except loopback local development; `shared/service-auth`): `GET /v1/boards` (dual-order response), idempotent `POST /v1/tablet-events` (`Idempotency-Key` header), `GET /v1/tablet-events` for listing. OpenAPI v1 freeze + Spectral lint (`npm run aac:openapi:lint`). Inference client with circuit breaker — reorder applied only when confidence ≥ threshold. Monolith proxy when `AAC_VIA_SERVICE=1` (`server/routes/registerAacProxyRoutes.ts`). Postgres store reads/writes `aac` schema when present. Vitest: `npm run aac-service:test` / `npm test -- aac-service`. See [docs/AAC_CLIENT_FALLBACK.md](docs/AAC_CLIENT_FALLBACK.md), [docs/AAC_DUAL_RUN.md](docs/AAC_DUAL_RUN.md).

### `inference-service/` (~300 Python) — predict/tiles + predict/symbols (:4003)

FastAPI baseline model server: frequency + Markov predictions, composite confidence (ADR 005), in-process cache with catalog-version invalidation, strict candidate validation (never invent ids). Migration `051` grants reader role `auxel_inf_svc` on `mlplatform` feature tables. `/health`, `/ready` (model + feature store), `/metrics` Prometheus. pytest via `npm run inference:test` (uses `.venv-voice` or `INFERENCE_PYTHON`, `PYTHONPATH=..:.`). OpenAPI Spectral: `npm run inference:openapi:lint`. Models failing eval bars register `disabled`; deterministic order preserved. ADRs [005](docs/adr/005-aac-inference-confidence.md), [007](docs/adr/007-inference-service-reader.md).

### `assessment-service/` (~500 TypeScript) — assessment extraction (:4004)

Express sidecar behind the same service-token boot rule: `GET /health`, `GET /ready`, `GET /v1/skill-assessments/latest`, `POST /v1/skill-assessments`, `POST /v1/assessment/analyze`, `GET /v1/assessment/item-bank`. Reads and writes the `assessment` schema ([ADR 009](docs/adr/009-assessment-schema-extraction.md); psychometrics run in shadow, [ADR 010](docs/adr/010-assessment-psychometrics-shadow.md)). The monolith proxies to it only when `ASSESSMENT_VIA_SERVICE=1`; otherwise `registerAssessmentRoutes` serves assessment in-process.

**Impact.** Two owners of one schema during cutover: a column change must land in the monolith and the service together. AI analysis stays off in production (`assessmentAiAnalysis`).

### `docs/` (~9k markdown) — governance that CI actually enforces

Not decorative. `INSTRUCTIONAL_SAFETY_DATA.md` is the FERPA gate (legal review still “not recorded”). ADRs 001–012 (mlplatform schema, auth dual-write / verify reader / write owner, instructional decision, inference confidence and reader, play-comm compose removal, aac and assessment schema extraction, psychometrics shadow, multimodal RFC, metric instance identity). `v1_intel` is the V1 scope authority; `backlog/` holds one ticket doc per change. Runbooks for instructional halt / critical halt / pilot halt. `BEHAVIORAL_LEARNING.md` maps the closed loop; **module inventory snapshots:** `BEHAVIORAL_LEARNING_NOTES.md`, `ADAPTIVE_UI_NOTES.md`, `PLAYTIME_NOTES.md`. `SECURITY.md` / `OPERATIONS.md` / `REDIS.md` / `EVENTS.md` / `OBSERVABILITY.md` describe boot policy, probes, Alertmanager. `engine-behavior-inventory.md` is generated; `check:engine-inventory` fails on drift.

**Impact.** School deploy is blocked by a **sentence in a markdown file** plus process, not a feature flag. Privilege-guard scripts grep SQL for unauthorized GRANTs. If docs and code diverge, reviewers currently have no automated “doc is stale” check except inventory and contracts.

### `migrations/` (~3.6k SQL incl. `_down` files) — additive history the running app assumes

Lexical `001`–`076` (indexes, OTPs, voice events, mail, care plan, tablet/behavior events, therapist, crisis, pronunciation, outbox, adaptive v2, mlplatform schema, auth dual-write, instructional_decisions / support JSONB / review queue / pilot opt-in, retention policy seed, **inference reader `051`**, **aac schema `052`–`054`**; since August: behavior apply idempotency and care-plan replace audit `055`–`058`, assessment item bank, schema move, versioning and role grants `059`–`064`/`071`, therapist access audit `061`, LAP stars and theme `062`–`063`, parental controls and screen time `065`/`069`, child-mode locks `067`, Playtime sessions, settings, world ledger, allowed lists, progression and reset audit `066`–`076`, voice enrollments and client event ids `072`/`074`, pending object deletions `075`). `scripts/migrate.sh` applies them in order and records a `schema_migrations` ledger; only recent files have a `_down` pair (7 of 76). CI: `drizzle-kit push --force` for baseline then `psql` every file. Production must not use `push --force` as the migrate tool.

**Impact.** Skip a file → outbox insert throws, instructional persist throws, dual-write grants missing. `instructional_support` JSONB on `child_profiles` couples Configuration complexity to pace **and** choice floor — disclosed in UI because it is one knob, two effects. Auth dual-write (`039`) means users/sessions may exist in `public` and reserved `auth` schema; `check:auth-schema-drift` exists because those column sets can skew.

### `contracts/` (~1.5k JSON) — generated freeze of HTTP and events

`contracts/http/` and `contracts/events/` plus `contracts.drift.test.ts`. Runtime source of truth is Zod in `shared/`. JSON freeze is **only** the artifacts enumerated in [`docs/SERVICE_CONTRACTS.md`](docs/SERVICE_CONTRACTS.md) / `scripts/generate-contracts.ts`. Changing an unlisted `api.*` schema does **not** fail `contracts:check`.

### `deploy/` (~825 lines) — local observability shape, not a cloud account

Caddyfile + local TLS material, OTEL collector, Prometheus scrape/rules (with `promtool` rule tests in `deploy/observability/tests/`), Grafana dashboards, Tempo, Loki, **Alertmanager**: the local config routes to a `local-sink` receiver; `alertmanager.prod.yml` pages PagerDuty and Slack from secret files and refuses to start without them (`scripts/ci-alertmanager-receiver.sh` guards it). `deploy/runbooks/` holds the deploy rollback, backup/restore, migration-056, household-beta and retention live-purge runbooks. Compose binds most ports to `127.0.0.1`.

**Impact.** `/health` vs `/ready` must stay excluded from SPA fallback or Caddy/k8s probes get HTML — `npm run verify:routes` (`server/routing.test.ts`) asserts `/health` is `{ status: "ok" }` with no `checks`, `/ready` includes `checks`, and `/api` is JSON 404. Alert rules on OTEL metric names can be wrong until first live scrape. This folder does **not** provision Neon/S3/Mailgun; those are env vars. Treating compose as “production” would expose `LISTEN_HOST=0.0.0.0` + `ALLOW_PUBLIC_BIND=1` on the app profile.

### `scripts/` + `script/` — CI teeth vs the production bundle

`scripts/` is bash/tsx guards: instructional all-in-one, no banned pace/load identifiers, no permission-log name collision with `adaptive_events`, no interactionTolerance policies, LAP mock-import allowlist (now empty), privilege GRANT guard, auth schema drift, AAC dual-write consistency (`check-aac-dual-write-consistency.ts`), retention **dry-run** (no deletes), engine inventory generator, contract generation with slice (`CONTRACTS_SLICE=all|aac|inference`), local PR CI mirror (`run-pr-ci-local.sh`), inference pytest wrapper (`run-inference-pytest.sh`), `start-voice-service.sh`. `script/build.ts` is the **only** production packager: Vite → `dist/public`, esbuild → `dist/index.cjs` + `dist/instrumentation.cjs`.

**Impact.** If a safety script is not in `.github/workflows/ci.yml`, it can be skipped on PRs (instructional-all is now a job; GitHub “required check” is still a branch-protection click). `retention-dry-run.ts` is why deletion is not production-ready. Changing `script/build.ts` allowlists can drop a runtime dependency from the bundle and crash boot.

### `auth-service/` — verify-only runtime + OpenAPI freeze

OpenAPI 3 for login/logout/session verify, password reset, therapist invites. Spectral lint + baseline diff in npm scripts. Runtime (Phase 1) implements `GET /health`, `GET /ready`, and `POST /v1/session/verify` only, on `127.0.0.1:4001`. The monolith remains session write owner. Session verification in the Node process is feature-flagged (`AUTH_VERIFY_VIA_SERVICE`, default off). ADR-002 dual-write stays inside the monolith; ADR-003 authorizes SELECT-only reads of `auth.users` / `auth.sessions` by `auxel_auth_svc`.

**Impact.** Enabling `AUTH_VERIFY_VIA_SERVICE` without a healthy auth-service yields **503** on `requireAuth` routes (not mass 401). Cookie remains `auxel_session`. Isolation script `ci-auth-no-lap-import.sh` exists so the service cannot import Learn & Play.

### Rollout gates (verify via service)

Enable in development/staging first. Production only after ADR-002 consistency checker reports zero divergence for 48h. Rollback: set `AUTH_VERIFY_VIA_SERVICE=false`. Keep the flag through a 7-day soak; local-read removal is a separate follow-up.

| Gate | Threshold | Rollback |
|------|-----------|----------|
| Verify upstream error rate | < 0.1% over 1h | Disable flag |
| p99 verify latency | < 50ms added vs staging baseline | Disable flag |
| Contract validation failures | 0 in 24h | Disable flag + fix client/service |
| Dual-write consistency | `npm run check:auth-dual-write-consistency` zero divergence 48h | Do not enable prod |

### `test/` (~5.4k lines here; most tests are colocated)

Vitest configs for system (behavior closed-loop, account deletion and restore, migrations against Postgres), stress (50k iterations), load (k6-ish), property, and **synthetics** (`test/synthetics/`: 29 catalog journeys, actions and an evaluator, run by `synthetics.yml`). `test/setup.ts` is MSW + env for the unit suite (4,967 tests in 373 files under client/server/shared; 3 Talk tests fail on `dev` and are fixed on `feat/v1-tablet-reliability`).

**Impact.** `ci.yml` runs `npm test`. `ci-deep.yml` now also runs on pull requests (system tests, test-inbox boundary probe, backup/restore drill, auth dual-write integration, deploy/rollback drill), but a check only blocks a merge if branch protection requires it. Stress is not a prod SLO.

### `.github/` — what actually blocks merge

Twelve workflows. `ci.yml`: tsc + unit tests, lint on changed files, schema-drift, contracts, privilege-guard, **instructional-safety**, lap-mock-import-guard, edge-boundary. `ci-deep.yml`: the deep jobs above. `security.yml`: gitleaks secret scan over the change's commits, dependency audit, Semgrep SAST. `observability-rules.yml`: rule tests and dashboard checks. `evidence-audit.yml`, `synthetics.yml` (scheduled), and per-service CI (`auth-service-ci`, `aac-service-ci`, `inference-service-ci`, `voice-service-ci`, built on `service-ci-template.yml`) plus `auth-service-openapi.yml`. Hosted runs are not currently completing (cause still open, plan item 0.0), so checks are run locally from the same YAML until that is fixed.

**Impact.** Branch protection must list job name `instructional-safety` as required or the YAML job is advisory. `drizzle-kit push --force` in migration-validate is a CI convenience, not a prod migrate command. Separate workflows lint aac-service and inference-service OpenAPI (`aac-service-openapi.yml`, `inference-service-ci.yml`); contract slices in `generate-contracts.ts` allow stacked PRs to freeze only the slice they own.

### `release/` — what V1 is allowed to ship

`v1.0.features.json` holds the approved production value of every release flag; `npm run release:manifest -- --expect release/v1.0.features.json` fails on any difference.

**Impact.** Turning a feature on for V1 is a reviewed change to this file, not an environment variable alone.

### `attached_assets/` and `uploads/`

`attached_assets` is Vite `@assets` (design dumps). `uploads/` is the local disk backend for `objectStore.ts` when `OBJECT_STORE_BUCKET` is unset — voice reference clips can land here. **Impact:** gitignore this; do not treat it as durable or multi-replica; child-delete must eventually unlink objects in S3/R2 *and* this directory.

---

## Line counts

### How these were counted (Oct 2026)

`cloc` was not available for this refresh, so these are **non-blank lines including comments and tests**, counted over product directories with `node_modules`, `dist`, `.venv*`, `attached_assets`, `uploads` and `package-lock.json` excluded. They are larger than August's `cloc` code-line figures by method, not only by growth; compare like with like.

```
TypeScript 120,236 | Markdown 11,455 | YAML 5,403 | JSON 5,300 | Python 3,703 | SQL 3,632 | Shell 3,487 | CSS 1,258 | JavaScript 1,239
SUM: 1,592 files, 155,713 non-blank lines
```

**Biggest directories by non-blank lines**

| Directory | Lines | Dominant language |
|-----------|------:|-------------------|
| `server/` | 43,983 | TypeScript |
| `client/` | 38,436 | TypeScript |
| `shared/` | 29,949 | TypeScript |
| `docs/` | 8,940 | Markdown |
| `scripts/` | 7,044 | Shell / TypeScript |
| `test/` | 5,356 | TypeScript |
| `migrations/` | 3,607 | SQL |
| `contracts/` | 3,361 | JSON |
| `deploy/` | 3,139 | YAML |
| `auth-service/` | 2,040 | YAML (OpenAPI) |
| `mlplatform/` | 1,884 | Python |
| `voice-service/` | 1,578 | Python |
| `.github/` | 1,398 | YAML |
| `aac-service/` | 822 | TypeScript |
| `inference-service/` | 550 | Python |
| `assessment-service/` | 518 | TypeScript |

The three TypeScript trees (`client` + `server` + `shared`) are ~72% of these lines. That is why “isomorphic shared” is both the maintainability win and the coupling hazard.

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
├── assessment-service/
│   ├── src/
│   └── tests/
├── auth-service/
│   ├── openapi/
│   ├── src/
│   └── tests/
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
│   ├── observability/
│   └── runbooks/
├── docs/
│   ├── adr/
│   ├── backlog/
│   ├── runbooks/
│   └── samples/
├── inference-service/
│   └── tests/
├── migrations/
├── release/
├── mlplatform/
│   ├── etl/
│   ├── feast_repo/
│   ├── mlflow/
│   ├── monitoring/
│   └── scripts/
├── script/
├── scripts/
├── server/
│   ├── accountDeletion/
│   ├── events/
│   ├── mail/
│   ├── observability/
│   ├── routes/
│   ├── security/
│   ├── storage/
│   │   ├── db/
│   │   └── memory/
│   └── synthetics/
├── shared/
│   ├── aac-service/
│   ├── adaptive/
│   ├── assessment/
│   ├── auth-service/
│   ├── behavior/
│   ├── communicationBoards/
│   ├── events/
│   ├── inference-service/
│   ├── instructional-safety/
│   ├── learn-and-play/
│   ├── pronunciation/
│   ├── service-auth/
│   ├── sessionLogs/
│   └── synthetics/
├── test/
│   ├── lib/
│   ├── load/
│   ├── property/
│   ├── stress/
│   ├── synthetics/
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
| **Assessment service** | `cd assessment-service && npm run dev` (default port 4004). | Skill assessments, item bank, optional analysis; used when `ASSESSMENT_VIA_SERVICE=1`. |
| **Inference service** | `cd inference-service && uvicorn main:app --host 127.0.0.1 --port 4003` (or `npm run inference:test` for pytest). Compose profile `inference`. | Tile/symbol predictions; mlplatform reader. |
| **Compose sidecars** | `docker compose up -d` redis/caddy/otel/prometheus/grafana/alertmanager/tempo/loki. | Infra. |

**Optional:** `auth-service/` (verify-only; traffic only when `AUTH_VERIFY_VIA_SERVICE=true`), `assessment-service/` (traffic only when `ASSESSMENT_VIA_SERVICE=1`). **Build-only:** `script/build.ts`.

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
cd assessment-service && npm run dev   # :4004 when testing ASSESSMENT_VIA_SERVICE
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

Production **exits** unless the startup policies pass: `PUBLIC_APP_URL=https://…`, `DATABASE_URL`, `REDIS_URL`, `OBJECT_STORE_BUCKET`, `RECAPTCHA_SECRET_KEY`, a non-default `TELEMETRY_HASH_SECRET`, and URL + token for each via-service flag that is on. Learn & Play stays off unless `ENABLE_LEARN_AND_PLAY=1` and `VITE_ENABLE_LEARN_AND_PLAY=true`. Check a build against the approved release values with `npm run release:manifest -- --expect release/v1.0.features.json`.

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

Child mode (caregiver PIN)
  → child_mode_locks row
  → every /api call → childModeGate allowlist (deny by default)
  → tablet events and session logs stay reachable
  → the crisis child-signal is NOT yet allowlisted on dev, so a locked tablet cannot raise a safety alert
    (fix in flight on fix/1-7a-indirect-id-authz)

Account deletion
  → server/accountDeletion (every classified child/account table)
  → stored objects deleted, failures to pending_object_deletions
  → hourly sweep retries until each object is gone
```

---

## Open questions

- Where does a real environment run? No cloud provider is chosen yet; Postgres and Redis run locally, and Redis is already mandatory in production.
- When will hosted CI run again, and which checks will branch protection require (`instructional-safety`, `ci-deep`, `security`)?
- `dev` is behind `main` for some merged work (RAG design docs, S3-4 deletion follow-ups); when is it brought level?
- Has the **AAC extraction stack** been soak-tested in staging with `AAC_SCHEMA_DUAL_WRITE=1` and zero parity drift for 48h+? Same question for the assessment schema move.
- Has `mlplatform`, `auth-service` or `assessment-service` ever received production traffic?
- Backups/PITR: enabled? last restore drill outside CI?
- Who receives Alertmanager pages (`alertmanager.prod.yml` needs the PagerDuty key and Slack webhook files)?
- In flight on branches, not on `dev` yet:
  - production database and transport TLS policy (B4);
  - BLM sign-off gate, rule effectiveness and sign-off packet;
  - crisis alert fixes and reminder;
  - the RAG evidence corpus and passage feedback;
  - release gating beyond the tablet;
  - authorization through indirect ids.

  Update this snapshot when they merge.
