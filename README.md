# AuXel (HelpAccessible)

**AuXel** helps autistic children communicate and practice skills with **caregiver control**, while giving families a **clear, evidence-informed** picture of what to do next—not a diagnostic verdict and not a hidden behavior-scoring game.

The mission is to keep **Talk / AAC always reachable**, make practice **predictable and caregiver-configured**, and build an explicit bridge from **in-app practice → real-world generalization**—without turning Playtime into a BLM/ABA scoring engine, and without claiming psychometrics or cutovers that ops has not verified.

This repo is the full-stack product: **React client**, **Express API**, **shared types** (Drizzle + Zod), **PostgreSQL** (in-memory fallback for local/tests), optional sidecars (**voice**, **aac**, **auth**, **inference**), and a **Vitest** suite.

**Contributors:** clone → [Quickstart](#quickstart) → [Mission](#mission) → [docs/BEHAVIORAL_LEARNING.md](docs/BEHAVIORAL_LEARNING.md) for the caregiver closed-loop map. Module inventories: [BEHAVIORAL_LEARNING_NOTES.md](docs/BEHAVIORAL_LEARNING_NOTES.md), [ADAPTIVE_UI_NOTES.md](docs/ADAPTIVE_UI_NOTES.md), [PLAYTIME_NOTES.md](docs/PLAYTIME_NOTES.md). Contracts: [ARCHITECTURE.md](./ARCHITECTURE.md). Governance: [docs/GOVERNANCE.md](docs/GOVERNANCE.md). **V1 release scope and order of work:** [docs/v1_intel](docs/v1_intel) (with the owner amendments in its §18) and [docs/V1_REMAINING_WORK.md](docs/V1_REMAINING_WORK.md). **Branching and review process:** [CONTRIBUTING.md](CONTRIBUTING.md).

---

## Table of contents

1. [Mission](#mission)
2. [Why AuXel](#why-auxel)
3. [What ships](#what-ships)
4. [Architecture](#architecture)
5. [Behavioral learning & adaptive engine](#behavioral-learning--adaptive-engine)
6. [Tech stack](#tech-stack)
7. [Prerequisites](#prerequisites)
8. [Quickstart](#quickstart)
9. [Common commands](#common-commands)
10. [Environment variables](#environment-variables)
11. [Database & auth](#database--auth)
12. [API, security & ops](#api-security--ops)
13. [Product surfaces](#product-surfaces)
14. [Testing](#testing)
15. [Documentation index](#documentation-index)
16. [Project structure](#project-structure)
17. [Troubleshooting](#troubleshooting)
18. [Production](#production)

---

## Mission

### North star

Transform daily support from **fragmented tools** into one household system where:

1. The child can **say what they need** (AAC / Talk / optional cloned voice).
2. Caregivers **configure** how practice looks (theme, complexity, sensory, availability).
3. The product adapts the **tablet UI contract** safely (adaptive engine + instructional safety).
4. Caregivers get a **closed loop for behavior support** (ABC → patterns → interventions → care plan → outcomes → crisis when needed).
5. Practice can grow toward **real-world generalization**—explicit caregiver-mediated extensions, not automatic clinical conclusions.

Display and interaction adapt from the child profile and assessment—**theme**, **complexity**, **interface type**, and **sensory preferences**—so the same codebase scales down for minimal-demand sessions and up for richer communication surfaces.

### Hard boundaries (non-negotiable)

| Boundary | Meaning in this repo |
|----------|----------------------|
| **Communication first** | Talk / AAC must remain available under overload and Quiet Mode contracts. Adaptive UI must not hide the essential communication path. |
| **Playtime is behavior-blind** | Play-comm / My World must **not** read `behavior_events` / pattern IDs, write the BLM pipeline, infer emotion/compliance/engagement, or treat game progression as clinical mastery. See [PLAYTIME_NOTES.md](docs/PLAYTIME_NOTES.md). |
| **Assessment is not a silent Rasch prod ship** | Deterministic skill assessment is the caregiver-facing path. Rasch/CAT/shadow tooling is **flag-gated**; adaptive psychometrics production requires a verified gate—see [docs/assessment/STATUS.md](docs/assessment/STATUS.md). Code never fabricates `GATE_VERDICT=VERIFIED`. |
| **Caregiver / therapist AuthZ** | Writes that persist clinical-adjacent state (e.g. assessment analyze) require **write** access; therapists are not owners by default. |
| **Not a diagnostic product** | Screening and “Diagnose” content is educational. Formal diagnosis stays with professionals. |
| **Honesty over ticket theater** | `CODE_READY` ≠ production Done. Dual-run soaks, GATE sign-off, and flag cutovers need real ops evidence ([AAC_DUAL_RUN.md](docs/AAC_DUAL_RUN.md), assessment STATUS). Prefer blocked/ops-gated status over optimistic Done. |

### Two loops (do not conflate)

| Loop | Who it serves | What it must not become |
|------|---------------|-------------------------|
| **Communication + Playtime** | Child (and caregiver configuration of practice) | A covert ABA/behavior-scoring game |
| **Behavioral learning** | Caregiver / therapist decision support | Automatic emotion labels from Playtime telemetry |

**PR decision rule:** *Does this change what the caregiver or child can do next, safely and honestly?* Yes → prioritize. No → defer. Do **not** put LLM output on the `PATTERN_INTERVENTION_MAP` path.

---

## Why AuXel

- **Child-centered communication** — AAC board packs as native tile grids; optional cloned voice (Qwen3-TTS) or browser TTS; adaptive contracts keep Talk reachable.
- **Caregiver-configured practice** — Theme, complexity, sensory, and Learn & Play / Playtime flags stay under caregiver and product gates—not child self-escalation into clinical surfaces.
- **Action loop, not only charts** — Events → patterns → ranked interventions → care plan → completion/outcomes → crisis when needed ([BEHAVIORAL_LEARNING.md](docs/BEHAVIORAL_LEARNING.md)).
- **Spectrum-wide display** — One codebase scales demand down and up without forking per profile ([ARCHITECTURE.md](./ARCHITECTURE.md)).
- **No substitute for clinicians** — Educational screening only; AuXel complements clinical care.

---

## What ships

| Surface | Route(s) | Purpose |
|---------|----------|---------|
| **Home** | `/` | Marketing/entry, branding, auth CTAs |
| **Auth** | `/login`, `/signup`, `/forgot-password`, `/reset-password` | Account + password recovery |
| **Onboarding** | `/welcome` | First-run child profile + consent |
| **Child tablet** | `/child` | AAC Talk, always available, including when Learn & Play is off and while offline. The six core support words (Help, Break, Stop, No, More time, All done) sit on Talk. Taps queue on the device per child and sync when the network is back. Playtime tab and, when the Learn & Play UI is on, Fast Support + Neutral Stop (play-comm) |
| **Skill assessment** | `/assessment` | Six-domain ABA questionnaire → support tier + complexity |
| **Caregiver dashboard** | `/dashboard/*` | Overview, config, logs, ABC, diagnose, visit packet, account, adaptive, voice analytics |
| **Learn & Play** (opt-in) | `/play/*`, `/dashboard/learn-and-play` | **Playtime** tab on the child tablet plus caregiver companion (composer, Core 40, Fast Support, Partner Mirror). Skill-tree galaxy stays. Includes **My World** (collections, caregiver-allowed decorations, caregiver-only world reset). **Off** unless `ENABLE_LEARN_AND_PLAY=1` / `VITE_ENABLE_LEARN_AND_PLAY=true`; **off in V1** (see below) |
| **Therapist** | `/dashboard/therapist`, `/dashboard/therapist/accept` | Invite accept + read-only linked-child summary |

### V1 release scope

The V1 release is defined by [docs/v1_intel](docs/v1_intel) and its §18 amendments; [docs/V1_REMAINING_WORK.md](docs/V1_REMAINING_WORK.md) holds the order of work and the evidence each step needs.

| In V1 | Out of V1 (code kept, flag off) |
|-------|---------------------------------|
| Talk, always available and **offline including cold start** (today: offline while the page is open; cold start needs the native app, board item 4.1); the caregiver/therapist workflow (ABC, care plans, outcomes, recommendations); deterministic behavioral learning; the instructional safety gate; the **Crisis Engine and banner**; in-app account deletion | Playtime **including Learn**; routines (`/play/routine` is frozen); sequential RL; the advanced data pipeline; assessment OpenAI analysis |

Release-controlled features are declared once in [`shared/featureRegistry.ts`](shared/featureRegistry.ts); every one defaults **off in production**, and an unreadable value is off. The approved V1 values are in [`release/v1.0.features.json`](release/v1.0.features.json). Check a build against them with `npm run release:manifest -- --expect release/v1.0.features.json`. Merged PRs and green tests are not release readiness: each V1 step needs recorded evidence (see V1_REMAINING_WORK).

Protected routes use **`ProtectedRoute`**: unauthenticated → `/login`; caregiver onboarding incomplete or no child → `/welcome`; therapists → `/dashboard/therapist`.

---

## Architecture

```
Browser (React + Vite)
    → HTTP (dev: Vite HMR via Express)
    → Express (API + static in production)
        → Storage (Postgres / Memory) + object store (voice / mail)
        → Behavior pipeline (shared/behavior) → care plan / crisis
        → Adaptive engine (shared/adaptive) → tablet UI contract
        → Outbox → Redis Streams (when REDIS_URL set)
        → optional VOICE_TTS_SERVICE_URL → FastAPI voice worker (Qwen3-TTS)
```

```
Caregiver signup → /welcome → /assessment (recommended)
    → /dashboard/config (boards, theme, voice)
    → /child (daily AAC) + /dashboard (recommendations, SOS) + /dashboard/abc-log
    → optional therapist invite → /dashboard/therapist
```

Module contracts (inputs, outputs, ownership): **[ARCHITECTURE.md](./ARCHITECTURE.md)**. Folder-level inventory snapshot: **[ARCHITECTURE_NOTES.md](./ARCHITECTURE_NOTES.md)**.

---

## Behavioral learning & adaptive engine

Two related systems—**not** the same audit trail, and **not** the Playtime product loop (see [Mission](#mission)).

| System | Job | Canonical docs / code |
|--------|-----|------------------------|
| **Behavioral learning** | Events → patterns → ranked interventions → care-plan apply → completion → outcomes → crisis/therapist | [docs/BEHAVIORAL_LEARNING.md](docs/BEHAVIORAL_LEARNING.md), [docs/behavior-evidence-map.md](docs/behavior-evidence-map.md), `shared/behavior/` |
| **Adaptive engine** | State vector → policies → landscape → **tablet UI contract** (what the child can see/do now) | `shared/adaptive/`, `server/adaptiveEngine.ts`, [docs/ADAPTIVE_UI_NOTES.md](docs/ADAPTIVE_UI_NOTES.md) |
| **Playtime / play-comm** | Caregiver-gated communication practice overlays; banned clinical fields | [docs/PLAYTIME_NOTES.md](docs/PLAYTIME_NOTES.md), `shared/learn-and-play/play-comm/` |

**Status:** Phase 3 care-plan closed loop and Phase 4 therapist/crisis are **shipped**. Remaining work is Phase 5 hardening, visit-packet action coverage, and beta adoption—not rebuilding the loop. AAC dual-run and assessment psychometrics gates remain **ops-gated** until evidence exists ([AAC_DUAL_RUN.md](docs/AAC_DUAL_RUN.md), [assessment/STATUS.md](docs/assessment/STATUS.md)).

**Coupling today:** ABC create may emit adaptive `SENSORY_OVERLOAD_DETECTED`. Pattern detections do not yet write adaptive `STABILITY_SIGNAL_RECORDED`. Play-comm must **not** write `behavior_events` or emit overload from Quiet Mode.

**Production readiness (READY-1, 2026-10-29):**
- **Done:** a second Done while an idea rests is the same completion.
- **Crisis:** a crisis retry email is claimed before it is sent, so it is sent once across instances.
- **Rule effectiveness:** it can't be differenced, and it runs at startup.
- **Adaptive engine:** Talk successes are grouped into one adaptive event (about 4.8× fewer bytes per tap), and Talk
  never hides words.
- **Cache:** clearing a child's cached recommendations works again.
- **Default event loader:** it says when it read only part of the window.
- **Load evidence:** [docs/behavior/LOAD.md](docs/behavior/LOAD.md) (`npm run bench:engines`).
- **Details:** [docs/backlog/READY-1-blm-adaptive-readiness.md](docs/backlog/READY-1-blm-adaptive-readiness.md).

Do **not** put LLM output on the `PATTERN_INTERVENTION_MAP` path. Thresholds and intervention maps live in code (`shared/behavior/`), not in this README.

---

## Tech stack

| Layer | Choices |
|-------|---------|
| **UI** | React 18, Wouter, TanStack Query, Tailwind, Radix, Framer Motion, Recharts |
| **API** | Express, Zod, typed routes in `shared/routes.ts` |
| **Data** | Drizzle + Postgres; in-memory for tests / quick start; object store for voice/mail blobs |
| **Voice** | Optional Qwen3-TTS worker (`voice-service/qwen_main.py`; MLX on Apple Silicon, PyTorch elsewhere); the older Coqui XTTS worker remains (`voice-service/main.py`); browser Web Speech fallback |
| **Auth** | Cookie `auxel_session`; Redis sessions when `REDIS_URL` set, else DB tokens |
| **Passwords** | Argon2id (`server/security/password.ts`); policy in `shared/passwordPolicy.ts` |
| **Tests** | Vitest, MSW (client), property/stress suites |

---

## Prerequisites

- **Node.js** 22 (`.nvmrc` pins 22). The app image (`node:22-bookworm-slim`) and the aac, assessment and auth
  service images (`node:22-alpine`) all run 22, and every CI job, the services' own workflows included, tests on 22.
  A running service container keeps its old Node until its image is rebuilt and the container recreated.
- **npm**
- **PostgreSQL** for durable data (Neon, Supabase, or local). Without `DATABASE_URL`, the app runs with **in-memory** storage (lost on restart).
- **Voice:** Python 3.11. The dev app installs and starts the Qwen3-TTS worker itself (see below). Apple Silicon runs it
  on the GPU through MLX; elsewhere it uses PyTorch.

---

## Quickstart

```bash
git clone <your-fork-or-repo-url>
cd HelpAccessible

cp .env.example .env
# Set DATABASE_URL (Neon/Supabase/local Postgres)
# Optional: VOICE_TTS_SERVICE_URL=http://127.0.0.1:8080

npm install
npm run voice:install  # downloads the pretrained voice model (about 2 GB); nothing is trained
npm run db:push    # Drizzle schema (new database)
npm run db:migrate # SQL migrations (outbox, indexes, FKs): needs DATABASE_URL exported
npm run dev        # default PORT=3000; or PORT=5001 npm run dev
```

Open the URL printed in the terminal (typically **`http://localhost:3000`**).

**One app, one port, everything on.** For local use, run a single app with Playtime and voice on:

```bash
ENABLE_LEARN_AND_PLAY=1 VITE_ENABLE_LEARN_AND_PLAY=1 \
PYTHON_BIN=python3.11 QWEN_VOICE_VENV_DIR=~/.auxel/qwen-voice-venv VOICE_EMBED_CACHE_DIR=~/.auxel/voice-embeddings \
npm run dev
```

- **Voice:** with `VOICE_TTS_SERVICE_URL` unset, or set to `http://127.0.0.1:8080`, the dev app starts the Qwen3-TTS
  worker on 8080 (`server/localQwenVoice.ts`).
  - `npm run voice:install` (part of the Quickstart) sets up the worker's Python environment and downloads the
    pretrained Qwen3-TTS model, then stops. The model is used as published: AuXel never trains or fine-tunes it.
    Enrolling a voice stores a short voice sample's embedding, not a new model.
  - If you skip it, the first start does the same setup and the model downloads on the first spoken phrase. Later
    starts reuse both.
  - Keep the venv and voice directories outside temporary folders, so enrolled voices survive.
  - `VOICE_AUTO_START_QWEN=0` turns the auto-start off.
- **macOS:** port 5000 is taken by AirPlay Receiver (System Settings → General → AirDrop & Handoff).
- **`SYNTHETICS_ENABLED=1`** needs `SYNTHETICS_CAREGIVER_PIN`, and provisions synthetic households in the database.
  Keep it off against a database that holds real families.

**Upgrading an existing database** (one built by an older `db:push`, with no migration ledger):
1. Back it up (`pg_dump -Fc`), and prove the backup restores into a scratch database.
2. Rehearse `npm run db:migrate` on that restored copy, and boot the app on the copy.
3. Only then migrate the real database, and compare row counts with the backup.

### Voice service (Qwen3-TTS)

The dev app starts it for you (above). To run it on its own, or in Docker:

```bash
./scripts/start-qwen-voice-service.sh         # http://127.0.0.1:8080 (MLX on Apple Silicon, PyTorch elsewhere)
docker compose --profile voice up -d voice    # packaged worker (voice-service/Dockerfile.qwen; CPU in Docker on a Mac)
curl -s http://127.0.0.1:8080/health          # {"engine":"qwen3-tts-mlx","model_loaded":...}
```

Only the Node app may call it: set the same `VOICE_SERVICE_TOKEN` for both, or let the dev app generate one. The older
Coqui XTTS worker remains at `./scripts/start-voice-service.sh`.

See [docs/VOICE.md](docs/VOICE.md) and [docs/VOICE_COQUI_STACK.md](docs/VOICE_COQUI_STACK.md).

### Optional: Redis + observability

```bash
docker compose up -d redis          # sessions + outbox → Streams — docs/REDIS.md
docker compose up -d otel-collector prometheus loki tempo grafana alertmanager
# The app exports to OTEL_EXPORTER_OTLP_ENDPOINT=http://127.0.0.1:4318; Grafana on http://127.0.0.1:3001
# Details: docs/OBSERVABILITY.md
```

---

## Common commands

```bash
npm run dev                 # Dev server + Vite
./scripts/start-voice-service.sh
./healthcheck.sh            # Probe Node /health (+ voice when configured)
npm run check               # TypeScript
npm test                    # Fast Vitest suite
npm run verify:routes       # /health, /ready, and /api never return SPA HTML
npm run test:system         # System / closed-loop suite (needs Postgres)
npm run test:synthetics     # Synthetic users in a real browser (see docs/MAPS_SYNTHETIC_TESTING.md)
npm run db:push             # Push Drizzle schema (new database)
npm run db:migrate          # Apply pending SQL migrations and record them (needs DATABASE_URL exported)
npm run db:migrate:status   # Deployed schema version and pending files
npm run check:migration-numbers  # Next free migration number; fails on reuse
npm run release:manifest -- --expect release/v1.0.features.json  # Release-controlled features vs V1 decisions
ADMIN_DATABASE_URL=postgres://<user>@localhost:5432/postgres npm run bench:engines  # Load evidence (disposable DB) → docs/behavior/LOAD.md
npm run lint:changed        # ESLint on changed files only
npm run build && npm start  # Production bundle + run
```

---

## Environment variables

Copy **`.env.example`** → **`.env`**. Full list and comments live there; highlights:

| Variable | Role |
|----------|------|
| **`DATABASE_URL`** | Postgres. Unset → in-memory storage. |
| **`PUBLIC_APP_URL`** | Canonical origin for reset links / Secure cookies (production requires `https://…`). |
| **`REDIS_URL`** | Redis sessions + outbox relay to `auxel:events`. |
| **`VOICE_TTS_SERVICE_URL`** | Voice worker base URL. Unset, or `http://127.0.0.1:8080`, lets the dev app start the local Qwen3-TTS worker itself. |
| **`VOICE_SERVICE_TOKEN`** | Shared secret between the app and the voice worker (only the app may call `/enroll`, `/synthesize`, `/warmup`). The dev app generates one when it starts the worker. |
| **`VOICE_AUTO_START_QWEN`**, **`PYTHON_BIN`**, **`QWEN_VOICE_VENV_DIR`**, **`VOICE_EMBED_CACHE_DIR`** | Dev-only auto-start of the Qwen3 worker: `0` turns it off; the Python to use (3.11 recommended); where its packages live; where enrolled voices are stored. Keep both directories outside temporary folders. |
| **`QWEN_TTS_MODEL`**, **`QWEN_TTS_BACKEND`** | Worker model and backend (`auto`, `mlx` or `torch`). Defaults: an 8-bit 1.7B Qwen3-TTS model with MLX on Apple Silicon. |
| **`BEHAVIOR_WINDOW_LOADER`** | How the BLM reads a child's events: `legacy` (default; the newest 200 of each kind), `shadow` (serves legacy, compares the windowed read), `active` (the whole window up to the cap). Truncation is reported either way. Costs: [docs/behavior/LOAD.md](docs/behavior/LOAD.md). |
| **`BEHAVIOR_PIPELINE_MAX_EVENTS`** | Event cap per kind for the windowed loaders (default 8000, clamped to 500–15000). |
| **`RAG_EVIDENCE`** / **`VITE_RAG_EVIDENCE`** | Source evidence on recommendations (E1–E3). Off in V1.0, and needs a source with recorded permission. |
| **`OPERATOR_API_TOKEN`** | Operator-only rule-effectiveness report (`x-auxel-operator-token`). Unset → the route answers 404. |
| **`SYNTHETICS_ENABLED`** (+ **`SYNTHETICS_CAREGIVER_PIN`**, `SYNTHETICS_*`) | Synthetic households for monitoring. They are created in the configured database, so keep it off against real families. |
| **`EMAIL_FROM`** + Mailgun / SMTP / Resend | Password reset and crisis email. |
| **`AUTH_SCHEMA_DUAL_WRITE`** | Fail-closed dual-write into schema `auth` (migration `039`). See [ADR 002](docs/adr/002-auth-schema-dual-write.md). |
| **`AUTH_VERIFY_VIA_SERVICE`** | Default `false`. When `true`, `sessionMiddleware` verifies sessions via auth-service (`POST /v1/session/verify`) instead of local Redis/`public.sessions`. Requires **`AUTH_SERVICE_URL`**. No silent fallback. See [ADR 003](docs/adr/003-auth-service-verify-reader.md). |
| **`AUTH_SERVICE_URL`** | Auth-service base URL (no trailing slash), e.g. `http://127.0.0.1:4001`. Required only when `AUTH_VERIFY_VIA_SERVICE=true`. |
| **`OTEL_EXPORTER_OTLP_ENDPOINT`** | Enables OpenTelemetry preload. |
| **`ASSESSMENT_AI_ANALYSIS`** | Default off. An `OPENAI_API_KEY` alone does **not** send anything: the assessment narrative (which includes caregiver free text) goes to OpenAI only when this is on **and** a key is set. Off in V1. |
| **`RAG_EVIDENCE`** | Adds reviewer-approved passages, claims, limitations, contradictions, and safety context after the BLM has finished. It never changes BLM selection or order. Production default: off. |
| **`OPENAI_API_KEY`** | Optional assessment narrative; used only with `ASSESSMENT_AI_ANALYSIS` on (else deterministic). |
| **`ENABLE_LEARN_AND_PLAY`** / **`VITE_ENABLE_LEARN_AND_PLAY`** | Opt-in Learn & Play APIs + UI (incl. play-comm, My World). Production default: off. |
| **`LAP_THEME_RESOLVER`**, **`LAP_CAREGIVER_OVERRIDE`**, **`LAP_KID_ONBOARDING`**, **`LAP_ILLUSTRATED_WORLD`**, **`LAP_GAME_FEEL`** | Playtime sub-flags, nested under `ENABLE_LEARN_AND_PLAY` (they are off whenever it is). Defined in `shared/featureRegistry.ts`. |
| **`OBJECT_STORE_BUCKET`** (+ `_REGION`, `_ENDPOINT`, `_ACCESS_KEY_ID`, `_SECRET_ACCESS_KEY`, `_FORCE_PATH_STYLE`) | S3/R2-style object storage for voice samples and mail blobs. **Required in production** (the server refuses to start without it). In development, unset means local files under `uploads/object-store/`, readable only by the app's user. |
| **`SHUTDOWN_DRAIN_TIMEOUT_MS`** | How long SIGTERM/SIGINT lets in-flight requests finish before cutting them off (default 10000, 0–60000). The platform's stop grace period must be longer. |
| **`PORT`** | HTTP port (see `package.json` `dev` script). |

A flag accepts `1`/`true`/`yes` for on and `0`/`false`/`no` for off. Anything else is off, in every environment.

reCAPTCHA vars are optional; signup/login work without them in development.

---

## Database & auth

- **With `DATABASE_URL`:** `npm run db:push` applies Drizzle schema (users, sessions, children, tablet/behavior events, care plan, crisis, mail, etc.). Then `npm run db:migrate` applies the SQL migrations through a ledger (`public.schema_migrations`): it records each file with its checksum, takes an advisory lock so two deploys cannot both run, and refuses an applied file whose contents changed. **Applied migrations are immutable: fix forward with a new numbered migration.** Details and how to adopt an existing database: [migrations/README.md](migrations/README.md). Latest: `073` Playtime world progression, `074` voice enrollments, `075` pending object deletions, `076` reset-audit actor.
- **Managed Postgres:** the app reads only `DATABASE_URL` (pool of 20). Production requires `sslmode=verify-full` in the URL for a remote database (B4); the app refuses to start otherwise.
- **Account deletion** (`DELETE /api/auth/account`): needs a session and the password again, and is refused in child mode and while aac-service also stores tablet events. One transaction deletes the account's rows and records every stored object (voice samples, mail blobs) to remove, so no object is orphaned; sessions are revoked before and after; objects are then deleted with a 10 s limit each, and any that fail are retried hourly by a sweeper. Each completed deletion logs one `account_deleted` line (user id and pending count only). The child-keyed table list lives in `server/accountDeletion/childDataTables.ts`, and a system test fails if a new table is not classified there. Design: [docs/backlog/S3-3-account-deletion.md](docs/backlog/S3-3-account-deletion.md). Not covered yet: the Redis event stream and voice-service embeddings.
- **Auth dual-write:** after `035`, apply `migrations/039_auth_schema_dual_write.sql`, set `AUTH_SCHEMA_DUAL_WRITE=true`, verify with `npm run check:auth-dual-write-consistency`.
- **Without `DATABASE_URL`:** `MemoryStorage` — fine for CI/UI; no durability.
- **Sessions:** signup/login set `auxel_session`; logout clears server-side. Password policy: 12–128 chars, ≥3 of 4 character classes (`shared/passwordPolicy.ts`). Reset invalidates all sessions.
- **HTTP hardening:** `trust proxy`, Helmet, sensitive-field redaction. Cookies: httpOnly, SameSite=lax, Secure in production (or via `COOKIE_SECURE` / HTTPS `PUBLIC_APP_URL`).

---

## API, security & ops

- **Health:** `GET /health` → JSON `{"status":"ok"}` (liveness; does no I/O, so a database blip cannot mark the container unhealthy). `GET /ready` is the dependency probe (Postgres / Redis) and answers 503 `{"status":"draining"}` once shutdown starts; the Caddy edge probes `/ready`.
- **Shutdown:** on SIGTERM/SIGINT the server stops its recurring jobs, reports not ready, stops accepting connections, lets in-flight requests finish (`SHUTDOWN_DRAIN_TIMEOUT_MS`), then stops the outbox relay, OpenTelemetry and the Postgres pool. Design: [docs/backlog/MI-4-sigterm-drain.md](docs/backlog/MI-4-sigterm-drain.md).
- **API namespace:** `/api/*`; unmatched API paths return JSON 404, never SPA HTML.
- **Rate limits:** global API + stricter auth POSTs — see `server/security/rateLimit.ts` and [docs/SECURITY.md](docs/SECURITY.md).
- **Security levels L1–L4:** [docs/SECURITY.md](docs/SECURITY.md). Host/pen-test ops: [docs/OPERATIONS.md](docs/OPERATIONS.md).
- **Events bus:** transactional outbox → Redis Streams — [docs/EVENTS.md](docs/EVENTS.md).

---

## Product surfaces

### Child

| Component | What it does |
|-----------|--------------|
| **Child Tablet** | Talk / Playtime; emits `tablet_events`; Mental Health safety tiles → crisis child-signal; Speak uses cloned voice when enrolled |
| **AAC board packs** | Frequency-grouped packs; taps validated via `shared/communicationBoards/` |
| **Pronunciation feedback** | Confirm/fix phrases → pronunciation overrides |
| **Play-comm** (L&P UI on) | Core 40 + typed composer with IndexedDB drafts; Fast Support tray; Neutral Stop options; Quiet Mode overlay. Never auto-opens `/support` on Stop; Quiet Mode never emits sensory-overload events; never writes `behavior_events` |

### Caregiver dashboard

| Page | Route | Role |
|------|-------|------|
| **Overview** | `/dashboard` | "What to do next" (Add to care plan / Done; Sources when evidence is on), "From the tablet" requests and hard moments, KPIs, crisis banner + SOS |
| **Configuration** | `/dashboard/config` | Theme, complexity, sensory, boards, voice enroll, TTS |
| **ABC Log** | `/dashboard/abc-log` | Antecedent–Behavior–Consequence ("When did it happen?") + patterns/recommendations |
| **Progress** | `/dashboard/progress` | Plain weekly sentences: Talk, hard moments (logged and said on the tablet), calm breaks, requests for help |
| **Logs** | `/dashboard/analytics` | Session-log table |
| **Visit Packet** | `/dashboard/visit-packet` | Clinician handoff export |
| **Diagnose** | `/dashboard/diagnose` | Visit prep (not a diagnostic tool) |
| **Adaptive** | `/dashboard/adaptive` | Adaptive state / UI contract explainability (not in the caregiver menu; Progress replaced it) |
| **Voice Analytics** | `/dashboard/voice-analytics` | Privacy-safe TTS telemetry |
| **Account** | `/dashboard/account` | Profile, children, therapist invite, **delete account** (asks for the password again, never available in child mode; removes the account, its children's data and stored objects; see Database & auth) |
| **Learn & Play** | `/dashboard/learn-and-play` | Playtime caregiver companion: missions, Partner Mirror, Said What They Meant (hidden unless UI flag) |

### Assessment, therapist, voice

- **Assessment** (`/assessment`) — six ABA domains → support tier + complexity; optional LLM summary. Server recomputes scores; psychometrics shadow/CAT remain flag-gated ([assessment/STATUS.md](docs/assessment/STATUS.md)).
- **Therapist** — invite from Account; read access expands via `assertChildAccess`; clinical writes stay caregiver-owner unless explicitly authorized.
- **Crisis** — pattern thresholds, recommendation neglect, caregiver SOS, child safety signals (`server/crisisEngine.ts`).
- **Voice** — enrollment wizard (checks the worker is reachable first) → Express proxy → `voice-service/` (Qwen3-TTS); browser TTS fallback.

---

## Testing

See **[docs/TESTING.md](docs/TESTING.md)** for the pyramid, CI tiers, and stress/k6 notes.

```bash
npm run check
npm test                 # Fast suite (includes production-gate unit + functional)
npm run test:stress      # High-iteration stress
npm run test:nightly     # Unit + stress with GC
npm run test:system      # Closed-loop / system tests
npm run verify:routes    # /health, /ready, /api JSON — never SPA HTML
npm run check:instructional-all
```

Production-gate map (flag, probes, Talk under overload): [docs/TESTING.md](docs/TESTING.md#production-gate-tests-contract--functional).

**Before you push:** the local checks that mirror CI are `npm run check`, `npm test`, `npm run lint:changed`, `npm run check:migration-numbers` and the guard scripts in `.github/workflows/ci.yml` (job `behavior-gates`: Playtime and assessment BLM walls, the reward-mechanics wall, the release-manifest check). CI fails on *new* ESLint errors in changed files, not on existing ones. Changes that touch Postgres also need `npm run test:system` against a database with the migrations applied. The wall guards fail any change to the Behavioral Learning Module files they list (for example `server/crisisEngine.ts`); those need the code owner.

**Synthetic users** (`npm run test:synthetics`) drive the real app in a browser: caregiver journeys, Talk including offline, screen-time lock, security checks. They run against a throwaway server and database, with Learn & Play both off (as V1 ships) and on; journeys for an excluded feature report BLOCKED, not passed, when it is off. See [docs/MAPS_SYNTHETIC_TESTING.md](docs/MAPS_SYNTHETIC_TESTING.md).

Manual smoke: [docs/INTEGRATION.md](docs/INTEGRATION.md). Beta: [docs/BETA_TESTING.md](docs/BETA_TESTING.md). Visual: [docs/VISUAL_QA.md](docs/VISUAL_QA.md).

---

## Documentation index

| Doc | Contents |
|-----|----------|
| **README.md** (this file) | Mission, product hub, setup, commands |
| **[ARCHITECTURE.md](./ARCHITECTURE.md)** | System diagram, Component Registry (incl. play-comm) |
| **[docs/assessment/STATUS.md](docs/assessment/STATUS.md)** | Assessment psychometrics gates (honest CODE_READY vs NOT_VERIFIED) |
| **[docs/AAC_DUAL_RUN.md](docs/AAC_DUAL_RUN.md)** | AAC dual-run soak / cutover exit criteria |
| **[docs/PLAYTIME_NOTES.md](docs/PLAYTIME_NOTES.md)** | Playtime isolation invariants (behavior-blind) |
| **[ARCHITECTURE_NOTES.md](./ARCHITECTURE_NOTES.md)** | Archived folder-level inventory (see ARCHITECTURE.md for current contract) |
| **[docs/BEHAVIORAL_LEARNING_NOTES.md](docs/BEHAVIORAL_LEARNING_NOTES.md)** | Behavioral Learning module inventory |
| **[docs/ADAPTIVE_UI_NOTES.md](docs/ADAPTIVE_UI_NOTES.md)** | Adaptive UI module inventory |
| **[CONTRIBUTING.md](./CONTRIBUTING.md)** | Dev lifecycle + docs sync |
| **[docs/BEHAVIORAL_LEARNING.md](docs/BEHAVIORAL_LEARNING.md)** | Closed-loop map (events → outcomes → crisis) |
| **[docs/behavior-evidence-map.md](docs/behavior-evidence-map.md)** | Pattern/intervention evidence |
| **[docs/LEARN_AND_PLAY_PRIVACY.md](docs/LEARN_AND_PLAY_PRIVACY.md)** | Learn & Play privacy notes |
| **[docs/GOVERNANCE.md](docs/GOVERNANCE.md)** | Ownership, RFCs, privileges, extraction gates |
| **[docs/EVENTS.md](docs/EVENTS.md)** / **[docs/REDIS.md](docs/REDIS.md)** | Outbox, Streams, Redis by stage |
| **[docs/OBSERVABILITY.md](docs/OBSERVABILITY.md)** / **[docs/OBSERVABILITY_BEHAVIOR.md](docs/OBSERVABILITY_BEHAVIOR.md)** | OTEL, Grafana |
| **[docs/ML_PLATFORM.md](docs/ML_PLATFORM.md)** | Offline ML warehouse (`mlplatform`) |
| **[docs/SERVICE_CI.md](docs/SERVICE_CI.md)** / **[docs/SERVICE_CONTRACTS.md](docs/SERVICE_CONTRACTS.md)** / **[docs/SERVICE_BOUNDARIES.md](docs/SERVICE_BOUNDARIES.md)** | CI, contracts, schemas |
| **[docs/MAPS_SYNTHETIC_TESTING.md](docs/MAPS_SYNTHETIC_TESTING.md)** | MAPS synthetic tester orchestrator (adversarial catalog, nightly campaigns) |
| **[docs/TESTING.md](docs/TESTING.md)** | Vitest, stress, functional logs |
| **[docs/VOICE.md](docs/VOICE.md)** / **[voice-service/README.md](voice-service/README.md)** / **[docs/VOICE_COQUI_STACK.md](docs/VOICE_COQUI_STACK.md)** | Voice enrollment; the Qwen3-TTS worker; Coqui ops |
| **[docs/SECURITY.md](docs/SECURITY.md)** / **[docs/OPERATIONS.md](docs/OPERATIONS.md)** | Security levels, host ops |
| **[docs/INTEGRATION.md](docs/INTEGRATION.md)** / **[docs/BETA_TESTING.md](docs/BETA_TESTING.md)** / **[docs/VISUAL_QA.md](docs/VISUAL_QA.md)** | QA checklists |
| **[docs/BACKLOG.md](docs/BACKLOG.md)** / **[docs/RESEARCH_ROADMAP.md](docs/RESEARCH_ROADMAP.md)** | Backlog & research |
| **[docs/v1_intel](docs/v1_intel)** | V1 product architecture and release control; §18 holds the owner amendments (these win over earlier text) |
| **[docs/V1_REMAINING_WORK.md](docs/V1_REMAINING_WORK.md)** | V1 work in order, status, verified defects, evidence each step needs |
| **[docs/backlog/](docs/backlog/)** | One document per ticket: problem, intended behaviour, governance, tests, evidence (S3-1 feature registry, S3-3 account deletion, S5-1 tablet queue, MI-4 shutdown, SEC-1 object store, and others) |
| **[migrations/README.md](migrations/README.md)** | Migration runner, ledger, numbering rules, per-migration notes |
| **[deploy/runbooks/](deploy/runbooks/)** | Deploy/rollback, backup/restore, retention purge, household beta |
| **[release/v1.0.features.json](release/v1.0.features.json)** | Approved V1 values for release-controlled features |
| **[docs/DATA_RETENTION.md](docs/DATA_RETENTION.md)** / **[docs/BEHAVIOR_DATA_RETENTION_GATE.md](docs/BEHAVIOR_DATA_RETENTION_GATE.md)** | Retention policy and its sign-off gate |
| **[docs/PLAYTIME_STATUS.md](docs/PLAYTIME_STATUS.md)** / **[docs/MY_WORLD_PHASE_STATUS.md](docs/MY_WORLD_PHASE_STATUS.md)** / **[docs/PLAYTIME_KID_PREFERENCE_LEGAL_GATE.md](docs/PLAYTIME_KID_PREFERENCE_LEGAL_GATE.md)** | Playtime / My World status and the legal gate |
| **[docs/INSTRUCTIONAL_SAFETY_LAYER.md](docs/INSTRUCTIONAL_SAFETY_LAYER.md)** / **[docs/BLM_VERIFICATION.md](docs/BLM_VERIFICATION.md)** | Instructional safety gate and BLM verification |

---

## Project structure

```
HelpAccessible/
├── client/                 # React app (Vite)
│   ├── public/
│   └── src/                # components, hooks, pages
│       └── components/learn-and-play/play-comm/  # PlayCommShell, composer, Fast Support, Quiet Mode
├── server/                 # Express, storage, security, adaptive, crisis, voice proxy
├── shared/                 # Schema, routes, behavior/, adaptive/, communicationBoards/
│   └── learn-and-play/
│       └── play-comm/      # Quiet Mode, AAC ranking helpers, functional support, banned-field guards
├── voice-service/          # FastAPI voice workers: Qwen3-TTS (qwen_main.py) and Coqui XTTS (main.py)
├── mlplatform/             # Offline ML warehouse scaffold
├── scripts/                # Operator + CI scripts (incl. play-comm banned-field checks)
├── migrations/             # SQL migrations + README (runner, ledger, numbering)
├── release/                # Approved feature values per release (v1.0.features.json)
├── deploy/                 # Caddy edge config, observability, runbooks
├── test/                   # Vitest setup, stress, system, load, synthetics (browser users)
├── docs/                   # incl. backlog/ (one doc per ticket) and v1_intel (V1 scope)
├── ARCHITECTURE.md
├── ARCHITECTURE_NOTES.md
├── drizzle.config.ts
├── vite.config.ts
└── package.json
```

---

## Troubleshooting

| Symptom | What to check |
|---------|---------------|
| **`/health` or `/api` returns HTML** | Stale bundle or wrong process. `npx kill-port 3000 && npm run build && npm start`, then `curl -i http://localhost:3000/health` — expect `application/json`. `GET /ready` is the dependency probe (Postgres / Redis). |
| **“Failed to fetch”** | Dev server running; correct origin; mixed-content. |
| **Port in use** | `PORT=5001 npm run dev`. |
| **localhost refused** | Start `npm run dev` / `npm start` and keep the terminal open. |
| **DB errors** | `DATABASE_URL`; reachability; `npm run db:push`. |
| **Voice enroll “entity too large”** | Only voice enroll/sample paths allow a large JSON body. Restart Node after pull. Ordinary `/api` routes are capped at 100kb (`JSON_BODY_LIMIT`). |
| **Cloned voice slow/silent** | Start voice service, set `VOICE_TTS_SERVICE_URL`, warmup via Configuration; `curl :8080/health` → `model_loaded: true`. |
| **Redirect to `/login`** | Session expired or cookie blocked. |
| **Password reset email missing** | `EMAIL_FROM` + Mailgun/SMTP/Resend. In development without mail, OTP may print in the server console. |

---

## Production

```bash
npm start
# or:
npm run build && NODE_ENV=production node --import ./dist/instrumentation.cjs --env-file=.env dist/index.cjs
```

**Docker (Compose profile `app`):**

```bash
AUXEL_BUILD_SHA=$(git rev-parse HEAD) docker compose --profile app build app
# Needs DATABASE_URL + PUBLIC_APP_URL=https://… in `.env` — docs/OPERATIONS.md
docker compose --profile app up -d app
curl -sS http://127.0.0.1:3000/health
```

**Verify routing:**

```bash
curl -i http://localhost:3000/health    # 200 application/json
curl -i http://localhost:3000/api       # 404 application/json
curl -i http://localhost:3000/          # 200 text/html (SPA)
```

**The image does not apply migrations.** It holds only the built app (`dist/`), `node_modules` and `package.json`: no `migrations/`, no `scripts/`, no `psql`. Run `npm run db:migrate` from a checkout of the same commit, with `DATABASE_URL` pointing at the target database, before starting a new version (`npm run db:migrate:status` shows what is pending). On a new database run `npm run db:push` first. `/health` stamps the build commit (`AUXEL_BUILD_SHA`) so a deploy or rollback can be verified. Rollback rules: [deploy/runbooks/behavior-deploy-rollback.md](deploy/runbooks/behavior-deploy-rollback.md). The compose app container needs a stop grace period longer than `SHUTDOWN_DRAIN_TIMEOUT_MS`; Docker's default is 10 s.

Production **refuses to start** without **`PUBLIC_APP_URL=https://…`** and Secure cookies ([`server/security/transportPolicy.ts`](server/security/transportPolicy.ts)). Node binds **`127.0.0.1`** by default (`LISTEN_HOST` to override; Compose app sets `0.0.0.0` + `ALLOW_PUBLIC_BIND=1`). Production also refuses to start without **`OBJECT_STORE_BUCKET`**. Also set **`NODE_ENV=production`**, **`DATABASE_URL`**, and secrets. Terminate TLS at the reverse proxy (local: Caddy — [docs/OBSERVABILITY.md](docs/OBSERVABILITY.md)).

**Mission-aligned ops note:** Treat production enablement of AAC cutover flags, auth-verify-via-service, Learn & Play, and assessment psychometrics as **separate ops gates**—not implied by a green CI build. Prefer closed household beta until retention, backups, and legal reviews recorded in ops/instructional-safety docs are complete.

---

## License

MIT (see **package.json** / repository policy).
