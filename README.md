# AuXel (HelpAccessible)

**AuXel** is a full-stack web app for **evidence-informed autism support**: an **AAC-style child tablet**, an **ABA-aligned skill assessment**, and a **caregiver dashboard** with analytics, configuration, ABC logging, behavior recommendations, and crisis alerts.

Display and interaction adapt from the child profile and assessment — **theme** (playful / calm), **complexity**, **interface type**, and **sensory preferences**.

This repo: **React client**, **Express API**, **shared types** (Drizzle + Zod), **PostgreSQL** (in-memory fallback for local/tests), optional **Coqui XTTS** voice service, and a **Vitest** suite.

**Contributors:** clone → [Quickstart](#quickstart) → [docs/BEHAVIORAL_LEARNING.md](docs/BEHAVIORAL_LEARNING.md) for the closed-loop map. Module inventories: [BEHAVIORAL_LEARNING_NOTES.md](docs/BEHAVIORAL_LEARNING_NOTES.md), [ADAPTIVE_UI_NOTES.md](docs/ADAPTIVE_UI_NOTES.md), [PLAYTIME_NOTES.md](docs/PLAYTIME_NOTES.md). Module contracts: [ARCHITECTURE.md](./ARCHITECTURE.md). Governance: [docs/GOVERNANCE.md](docs/GOVERNANCE.md).

---

## Table of contents

1. [Why AuXel](#why-auxel)
2. [What ships](#what-ships)
3. [Architecture](#architecture)
4. [Behavioral learning & adaptive engine](#behavioral-learning--adaptive-engine)
5. [Tech stack](#tech-stack)
6. [Prerequisites](#prerequisites)
7. [Quickstart](#quickstart)
8. [Common commands](#common-commands)
9. [Environment variables](#environment-variables)
10. [Database & auth](#database--auth)
11. [API, security & ops](#api-security--ops)
12. [Product surfaces](#product-surfaces)
13. [Testing](#testing)
14. [Documentation index](#documentation-index)
15. [Project structure](#project-structure)
16. [Troubleshooting](#troubleshooting)
17. [Production](#production)

---

## Why AuXel

- **Child-centered communication** — AAC board packs as native tile grids; optional cloned voice (Coqui XTTS) or browser TTS; Playtime difficulty tracks profile and assessment.
- **Caregiver clarity** — Profile, boards, voice, spectrum placement, recommendations, ABC log, and session/voice telemetry in one place.
- **Action loop, not only charts** — Events → patterns → ranked interventions → care plan → completion/outcomes → crisis when needed.
- **No substitute for clinicians** — Screening and “Diagnose” content is educational; formal diagnosis stays with professionals.

---

## What ships

| Surface | Route(s) | Purpose |
|---------|----------|---------|
| **Home** | `/` | Marketing/entry, branding, auth CTAs |
| **Auth** | `/login`, `/signup`, `/forgot-password`, `/reset-password` | Account + password recovery |
| **Onboarding** | `/welcome` | First-run child profile + consent |
| **Child tablet** | `/child` | AAC Talk / Playtime; events + optional cloned TTS; when Learn & Play UI is on: Fast Support + Neutral Stop (play-comm) |
| **Skill assessment** | `/assessment` | Six-domain ABA questionnaire → support tier + complexity |
| **Caregiver dashboard** | `/dashboard/*` | Overview, config, logs, ABC, diagnose, visit packet, account, adaptive, voice analytics |
| **Learn & Play** (opt-in) | `/play/*`, `/dashboard/learn-and-play` | **Playtime** tab on the child tablet plus caregiver companion (composer, Core 40, Fast Support, Partner Mirror). Skill-tree galaxy stays. **Off** unless `ENABLE_LEARN_AND_PLAY=1` / `VITE_ENABLE_LEARN_AND_PLAY=true` |
| **Therapist** | `/dashboard/therapist`, `/dashboard/therapist/accept` | Invite accept + read-only linked-child summary |
| **Dev only** | `/dashboard/test-inbox` | Mailgun test inbox when `import.meta.env.DEV` |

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
        → optional VOICE_TTS_SERVICE_URL → FastAPI Coqui XTTS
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

Two related systems — not the same audit trail.

| System | Job | Canonical docs / code |
|--------|-----|------------------------|
| **Behavioral learning** | Events → patterns → ranked interventions → care-plan apply → completion → outcomes → crisis/therapist | [docs/BEHAVIORAL_LEARNING.md](docs/BEHAVIORAL_LEARNING.md), [docs/behavior-evidence-map.md](docs/behavior-evidence-map.md), `shared/behavior/` |
| **Adaptive engine** | State vector → policies → landscape → **tablet UI contract** (what the child can see/do now) | `shared/adaptive/`, `server/adaptiveEngine.ts`, `/dashboard/adaptive` |

**Status:** Phase 3 care-plan closed loop and Phase 4 therapist/crisis are **shipped**. Remaining work is Phase 5 hardening, visit-packet action coverage, and beta adoption — not rebuilding the loop.

**Coupling today:** ABC create may emit adaptive `SENSORY_OVERLOAD_DETECTED`. Pattern detections do not yet write adaptive `STABILITY_SIGNAL_RECORDED`.

**PR decision rule:** *Does this change what the caregiver does next?* Yes → prioritize. No → defer.

Do **not** put LLM output on the `PATTERN_INTERVENTION_MAP` path. Thresholds and intervention maps live in code (`shared/behavior/`), not in this README.

---

## Tech stack

| Layer | Choices |
|-------|---------|
| **UI** | React 18, Wouter, TanStack Query, Tailwind, Radix, Framer Motion, Recharts |
| **API** | Express, Zod, typed routes in `shared/routes.ts` |
| **Data** | Drizzle + Postgres; in-memory for tests / quick start; object store for voice/mail blobs |
| **Voice** | Optional Coqui XTTS (`voice-service/`); browser Web Speech fallback |
| **Auth** | Cookie `auxel_session`; Redis sessions when `REDIS_URL` set, else DB tokens |
| **Passwords** | Argon2id (`server/security/password.ts`); policy in `shared/passwordPolicy.ts` |
| **Tests** | Vitest, MSW (client), property/stress suites |

---

## Prerequisites

- **Node.js** 20+
- **npm**
- **PostgreSQL** for durable data (Neon, Supabase, or local). Without `DATABASE_URL`, the app runs with **in-memory** storage (lost on restart).
- **Optional voice:** Python 3.11 + venv (`scripts/start-voice-service.sh`); Apple Silicon uses Metal (MPS).

---

## Quickstart

```bash
git clone <your-fork-or-repo-url>
cd HelpAccessible

cp .env.example .env
# Set DATABASE_URL (Neon/Supabase/local Postgres)
# Optional: VOICE_TTS_SERVICE_URL=http://127.0.0.1:8080

npm install
npm run db:push
npm run dev        # default PORT=3000; or PORT=5001 npm run dev
```

Open the URL printed in the terminal (typically **`http://localhost:3000`**).

### Optional: Coqui voice service

```bash
./scripts/start-voice-service.sh   # http://127.0.0.1:8080
# Ensure .env has VOICE_TTS_SERVICE_URL=http://127.0.0.1:8080
curl -s http://127.0.0.1:8080/health
```

See [docs/VOICE.md](docs/VOICE.md) and [docs/VOICE_COQUI_STACK.md](docs/VOICE_COQUI_STACK.md).

### Optional: Redis + observability

```bash
docker compose up -d redis          # sessions + outbox → Streams — docs/REDIS.md
# OTEL: docs/OBSERVABILITY.md (collector → Prometheus/Grafana)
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
npm run test:system         # System / closed-loop suite
npm run db:push             # Push Drizzle schema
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
| **`VOICE_TTS_SERVICE_URL`** | Coqui XTTS microservice base URL. |
| **`EMAIL_FROM`** + Mailgun / SMTP / Resend | Password reset and crisis email. |
| **`AUTH_SCHEMA_DUAL_WRITE`** | Fail-closed dual-write into schema `auth` (migration `039`). See [ADR 002](docs/adr/002-auth-schema-dual-write.md). |
| **`AUTH_VERIFY_VIA_SERVICE`** | Default `false`. When `true`, `sessionMiddleware` verifies sessions via auth-service (`POST /v1/session/verify`) instead of local Redis/`public.sessions`. Requires **`AUTH_SERVICE_URL`**. No silent fallback. See [ADR 003](docs/adr/003-auth-service-verify-reader.md). |
| **`AUTH_SERVICE_URL`** | Auth-service base URL (no trailing slash), e.g. `http://127.0.0.1:4001`. Required only when `AUTH_VERIFY_VIA_SERVICE=true`. |
| **`OTEL_EXPORTER_OTLP_ENDPOINT`** | Enables OpenTelemetry preload. |
| **`OPENAI_API_KEY`** | Optional assessment narrative (else deterministic). |
| **`ENABLE_LEARN_AND_PLAY`** / **`VITE_ENABLE_LEARN_AND_PLAY`** | Opt-in Learn & Play APIs + UI (incl. play-comm). Production default: off. |
| **`PORT`** | HTTP port (see `package.json` `dev` script). |

reCAPTCHA vars are optional; signup/login work without them in development.

---

## Database & auth

- **With `DATABASE_URL`:** `npm run db:push` applies Drizzle schema (users, sessions, children, tablet/behavior events, care plan, crisis, mail, etc.).
- **Auth dual-write:** after `035`, apply `migrations/039_auth_schema_dual_write.sql`, set `AUTH_SCHEMA_DUAL_WRITE=true`, verify with `npm run check:auth-dual-write-consistency`.
- **Without `DATABASE_URL`:** `MemoryStorage` — fine for CI/UI; no durability.
- **Sessions:** signup/login set `auxel_session`; logout clears server-side. Password policy: 12–128 chars, ≥3 of 4 character classes (`shared/passwordPolicy.ts`). Reset invalidates all sessions.
- **HTTP hardening:** `trust proxy`, Helmet, sensitive-field redaction. Cookies: httpOnly, SameSite=lax, Secure in production (or via `COOKIE_SECURE` / HTTPS `PUBLIC_APP_URL`).

---

## API, security & ops

- **Health:** `GET /health` → JSON `{"status":"ok"}` (use for load balancers — not `/`).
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
| **Play-comm** (L&P UI on) | Core 40 + typed composer with IndexedDB drafts; Fast Support tray; Neutral Stop options; Quiet Mode overlay. Never auto-opens `/support` on Stop; Quiet Mode never emits sensory-overload events |

### Caregiver dashboard

| Page | Route | Role |
|------|-------|------|
| **Overview** | `/dashboard` | Recommendations (Add to care plan / Done), KPIs, crisis banner + SOS |
| **Configuration** | `/dashboard/config` | Theme, complexity, sensory, boards, voice enroll, TTS |
| **ABC Log** | `/dashboard/abc-log` | Antecedent–Behavior–Consequence + patterns/recommendations |
| **Logs** | `/dashboard/analytics` | Session-log table |
| **Visit Packet** | `/dashboard/visit-packet` | Clinician handoff export |
| **Diagnose** | `/dashboard/diagnose` | Visit prep (not a diagnostic tool) |
| **Adaptive** | `/dashboard/adaptive` | Adaptive state / UI contract explainability |
| **Voice Analytics** | `/dashboard/voice-analytics` | Privacy-safe TTS telemetry |
| **Account** | `/dashboard/account` | Profile, children, therapist invite |
| **Learn & Play** | `/dashboard/learn-and-play` | Playtime caregiver companion: missions, Partner Mirror, Said What They Meant (hidden unless UI flag) |

### Assessment, therapist, voice

- **Assessment** (`/assessment`) — six ABA domains → support tier + complexity; optional LLM summary.
- **Therapist** — invite from Account; read-only clinical summary + packet export.
- **Crisis** — pattern thresholds, recommendation neglect, caregiver SOS, child safety signals (`server/crisisEngine.ts`).
- **Voice** — enrollment wizard → Express proxy → `voice-service/` (Coqui); browser TTS fallback.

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

Manual smoke: [docs/INTEGRATION.md](docs/INTEGRATION.md). Beta: [docs/BETA_TESTING.md](docs/BETA_TESTING.md). Visual: [docs/VISUAL_QA.md](docs/VISUAL_QA.md).

---

## Documentation index

| Doc | Contents |
|-----|----------|
| **README.md** (this file) | Product hub, setup, commands |
| **[ARCHITECTURE.md](./ARCHITECTURE.md)** | System diagram, Component Registry (incl. play-comm) |
| **[ARCHITECTURE_NOTES.md](./ARCHITECTURE_NOTES.md)** | Archived folder-level inventory (see ARCHITECTURE.md for current contract) |
| **[docs/BEHAVIORAL_LEARNING_NOTES.md](docs/BEHAVIORAL_LEARNING_NOTES.md)** | Behavioral Learning module inventory |
| **[docs/ADAPTIVE_UI_NOTES.md](docs/ADAPTIVE_UI_NOTES.md)** | Adaptive UI module inventory |
| **[docs/PLAYTIME_NOTES.md](docs/PLAYTIME_NOTES.md)** | Playtime (play-comm) module inventory |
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
| **[docs/VOICE.md](docs/VOICE.md)** / **[docs/VOICE_COQUI_STACK.md](docs/VOICE_COQUI_STACK.md)** | Voice enrollment + Coqui ops |
| **[docs/SECURITY.md](docs/SECURITY.md)** / **[docs/OPERATIONS.md](docs/OPERATIONS.md)** | Security levels, host ops |
| **[docs/INTEGRATION.md](docs/INTEGRATION.md)** / **[docs/BETA_TESTING.md](docs/BETA_TESTING.md)** / **[docs/VISUAL_QA.md](docs/VISUAL_QA.md)** | QA checklists |
| **[docs/BACKLOG.md](docs/BACKLOG.md)** / **[docs/RESEARCH_ROADMAP.md](docs/RESEARCH_ROADMAP.md)** | Backlog & research |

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
│       └── play-comm/      # Quiet Mode, AAC shadow, functional support, banned-field guards
├── voice-service/          # FastAPI + Coqui XTTS
├── mlplatform/             # Offline ML warehouse scaffold
├── scripts/                # Operator + CI scripts (incl. play-comm banned-field checks)
├── migrations/             # SQL migrations
├── test/                   # Vitest setup, stress, system, load
├── docs/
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
docker compose --profile app build app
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

Production **refuses to start** without **`PUBLIC_APP_URL=https://…`** and Secure cookies ([`server/security/transportPolicy.ts`](server/security/transportPolicy.ts)). Node binds **`127.0.0.1`** by default (`LISTEN_HOST` to override; Compose app sets `0.0.0.0` + `ALLOW_PUBLIC_BIND=1`). Also set **`NODE_ENV=production`**, **`DATABASE_URL`**, and secrets. Terminate TLS at the reverse proxy (local: Caddy — [docs/OBSERVABILITY.md](docs/OBSERVABILITY.md)).

---

## License

MIT (see **package.json** / repository policy).
