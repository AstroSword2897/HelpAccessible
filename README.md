# AuXel (HelpAccessible)

**AuXel** is a full-stack web application for **evidence-informed autism support**: an **AAC-style child tablet**, an **ABA-aligned skill assessment**, and a **caregiver dashboard** with analytics, configuration, and activity logs. Display and interaction patterns are meant to adapt across the spectrum—**theme** (playful / calm), **complexity**, **interface type**, and **sensory preferences** are driven by the child profile and assessment results.

This repository contains the **React client**, **Express API**, **shared types** (Drizzle + Zod), **PostgreSQL** persistence (with an in-memory fallback for local dev), and a growing **automated test suite** (Vitest).

---

## Table of contents

1. [Why AuXel](#why-auxel)
2. [What ships in this repo](#what-ships-in-this-repo)
3. [Architecture at a glance](#architecture-at-a-glance)
4. [Tech stack](#tech-stack)
5. [Prerequisites](#prerequisites)
6. [Quickstart](#quickstart-hosted-postgresql)
7. [Environment variables (complete reference)](#environment-variables-complete-reference)
8. [Database & storage](#database--storage)
9. [Authentication & sessions](#authentication--sessions)
10. [API behavior & limits](#api-behavior--limits)
11. [Security](#security)
12. [Theming & Polka background](#theming--polka-background)
13. [Branding & logo](#branding--logo)
14. [Testing](#testing)
15. [Manual QA & beta](#manual-qa--beta)
16. [Documentation index](#documentation-index)
17. [Project structure](#project-structure)
18. [Common commands](#common-commands)
19. [Troubleshooting](#troubleshooting)
20. [Production build & run](#production-build--run)

---

## Why AuXel

- **Child-centered communication** — Big-button intents (needs, distress, refusal, help) with optional ASL links, plus lesson and play modes whose difficulty tracks profile and assessment.
- **Caregiver clarity** — One place for profile, spectrum placement, recommended tablet complexity, and **session logs** tied to the child.
- **No substitute for clinicians** — Screening and “Diagnose” content is educational and preparatory; formal diagnosis and medical decisions stay with professionals (see [Diagnose](client/src/pages/dashboard/Diagnose.tsx) disclaimers).

---

## What ships in this repo

| Surface | Purpose |
| --------|--------|
| **Home (`/`)** | Entry, feature overview, auth links, **AppLogo** branding |
| **Auth** | `/login`, `/signup`, `/forgot-password`, `/reset-password` |
| **Dashboard** | `/dashboard`, `/dashboard/config`, `/dashboard/analytics`, `/dashboard/diagnose`, `/dashboard/account` |
| **Child tablet** | `/child` — Talk / Learn / Play |
| **Skill assessment** | `/assessment` — multi-step questionnaire + optional AI summary |

Protected routes use **`ProtectedRoute`** and redirect to `/login` when unauthenticated.

---

## Architecture at a glance

```
Browser (React + Vite)
    → HTTP / WebSocket (dev: Vite HMR)
    → Express (API + static in production)
        → Storage abstraction
            → PostgreSQL (recommended) OR in-memory (dev / no DATABASE_URL)
```

A diagram and narrative flow live in **[ARCHITECTURE.md](./ARCHITECTURE.md)**.

---

## Tech stack

| Layer | Choices |
| ----- | -------- |
| **UI** | React 18, Wouter, TanStack Query, Tailwind CSS, Radix UI, Framer Motion (tablet), Recharts (dashboard) |
| **API** | Express, Zod validation, typed routes in `shared/routes.ts` |
| **Data** | Drizzle ORM, Postgres; optional in-memory storage for tests / quick start |
| **Auth** | HTTP-only cookie `auxel_session`, server stores **SHA-256** of session token only |
| **Passwords** | scrypt-based hashing in `server/auth.ts` |
| **Tests** | Vitest, MSW (client), scenario tests in `shared/` |

---

## Prerequisites

- **Node.js** 20+ recommended  
- **npm** (bundled with Node)  
- **PostgreSQL** for durable data (Neon, Supabase, or local). Without it, the app still runs with **in-memory** storage (data lost on restart).

---

## Quickstart (hosted PostgreSQL)

```bash
git clone <your-fork-or-repo-url>
cd HelpAccessible

cp .env.example .env
# Set DATABASE_URL in .env (from Neon/Supabase or local Postgres)

npm install
npm run db:push    # apply schema
npm run dev        # default PORT=3000 in package script; override with PORT=5001 npm run dev
```

Open the URL printed in the terminal (typically **`http://localhost:3000`**).

---

## Environment variables (complete reference)

Copy **`.env.example`** → **`.env`**. Below is the full list used by this codebase.

| Variable | Required? | Role |
| -------- | ---------- | ---- |
| **`DATABASE_URL`** | For real persistence | PostgreSQL connection string. If unset, storage is **in-memory**. |
| **`OPENAI_API_KEY`** | No | Enables LLM-based **assessment analysis**; otherwise a deterministic summary is used. |
| **`RECAPTCHA_SECRET_KEY`** | No | Server-side **reCAPTCHA v3** verification for signup/login. |
| **`VITE_RECAPTCHA_SITE_KEY`** | No | Browser **reCAPTCHA v3** site key (must pair with secret). |
| **`RECAPTCHA_V2_SECRET_KEY`** | No | **reCAPTCHA v2** (checkbox) server secret. |
| **`VITE_RECAPTCHA_V2_SITE_KEY`** | No | **reCAPTCHA v2** site key. |
| **`PUBLIC_APP_URL`** | No | Canonical base URL for **password-reset** links in emails (behind reverse proxies). |
| **`EMAIL_FROM`** | No | **Required to send** password-reset mail (e.g. `AuXel <noreply@your-domain.com>`). |
| **`SMTP_HOST`** / **`SMTP_URL`** | No | **SMTP** first (Node **nodemailer**). Use `SMTP_URL` *or* `SMTP_HOST` (+ optional `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`). |
| **`RESEND_API_KEY`** | No | **Resend** if SMTP is not configured. |
| **`NODE_ENV`** | Automatic | `production` enables `Secure` cookie flag, etc. |
| **`PORT`** | No | HTTP port for the dev server (see `package.json` `dev` script default). |
| **`VOICE_TTS_SERVICE_URL`** | No | Base URL of the **Python Coqui XTTS** (or compatible) service — enables **`POST /api/voice/speak`**. See [docs/VOICE_COQUI_STACK.md](./docs/VOICE_COQUI_STACK.md). |

If reCAPTCHA vars are **unset**, signup/login still work (development-friendly). For production abuse protection, configure v3 and/or v2.

---

## Database & storage

- **With `DATABASE_URL`:** Drizzle **`npm run db:push`** creates/updates tables including `users`, `sessions`, `password_reset_tokens`, `password_reset_otps` (email OTP, **2‑minute** TTL, `TIMESTAMPTZ` + CHECKs), `child_profiles`, `session_logs`, `prompts`, `skill_assessments`.
- **Raw SQL:** `migrations/003_password_reset_otps.sql` (new installs); **`004_password_reset_otps_upgrade_to_pg_standards.sql`** if you already applied an older `003` without `TIMESTAMPTZ`/constraints.
- **Without `DATABASE_URL`:** `MemoryStorage` — good for CI and quick UI work; **no** durability.

Optional SQL files under **`migrations/`** for operators who prefer raw migrations alongside Drizzle.

---

## Authentication & sessions

- **Signup / login** create a session; **logout** clears it server-side and clears the cookie.
- **Forgot password** issues a **one-hour** reset token (hashed in DB); successful reset **invalidates all sessions** for that user.
- **Account** page: display name, password change, **multiple children** (profiles).

Cookies: **httpOnly**, **SameSite=lax**, **Secure** when `NODE_ENV=production`.

---

## API behavior & limits

- **Global:** `apiRateLimit` — **300 requests / minute / IP** on `/api/*`.
- **Auth POSTs:** `authRateLimit` — **10 requests / 15 minutes / IP** on signup, login, forgot-password, verify-reset-otp, reset-password.
- **Forgot password:** additionally **3 OTP emails / 10 minutes / email address** to limit abuse.

See **`server/security/rateLimit.ts`** and **`docs/SECURITY.md`**.

---

## Security

Security levels **L1–L4** (transport, authorization, abuse prevention, secret handling), automated checks, and manual protocols are documented in **[docs/SECURITY.md](./docs/SECURITY.md)**.

Host-level topics (antivirus, pen-test process) are in **[docs/OPERATIONS.md](./docs/OPERATIONS.md)**.

---

## Theming & Polka background

- **Themes:** `playful` vs `calm` on the child profile; applied globally via `ThemeSync` and CSS variables (`theme-calm` / `theme-playful` on `<html>`).
- **Polka background:** `client/src/components/PolkaBackground.tsx` + `client/src/index.css` — layered dots, viewport-relative motion, scroll parallax optional.

Tune **`--polka-yellow`**, **`--polka-blue`**, **`--polka-green`** in `client/src/index.css` for palette work.

---

## Branding & logo

The system logo is **`AppLogoMark` / `AppLogoWordmark`** in **`client/src/components/AppLogo.tsx`**, with a matching **`client/public/favicon.svg`**. The old Compass / plain “A” tile has been replaced across Home, Dashboard, and Assessment headers.

---

## Testing

See **[docs/TESTING.md](./docs/TESTING.md)** for the **test pyramid** (unit → property → functional → stress → k6 load), CI tiers, and limits of loop-based vs system testing.

```bash
npm run check   # TypeScript
npm test        # Unit, security, **fast-check property**, functional UI — fast (~2s)
npm run test:stress      # In-process stress: 150k deterministic loops + concurrent Promise.all + memory (skip w/o --expose-gc)
npm run test:stress:gc   # Same with `NODE_OPTIONS=--expose-gc` (enables heap bound test)
npm run test:nightly     # Full unit suite + stress:gc (nightly / pre-prod)
npm run test:all         # `test` + `test:stress` (no GC)
npm run test:watch
# HTTP load (k6): see test/load/README.md — requires running server + session cookie
```

- **~2800+ default tests** including **`shared/configExhaustive.test.ts`** and **`test/property/communication-board.property.test.ts`** (fast-check invariants).
- **`test/stress/`** — deterministic high iteration counts, **async concurrency** (`communication-board.concurrent.test.ts`), optional **heap** test (`communication-board.memory.test.ts` with `--expose-gc`). These complement but do **not** replace **k6** load tests.
- **`test/load/k6-session-logs.js`** — optional **parallel HTTP** load against `POST /api/session-logs` (see `test/load/README.md`).
- **`client/src/pages/child/ChildTablet.functional.test.tsx`** — RTL + MSW; writes **`test-results/frontend-functional-flow.jsonl`** (gitignored).
- **`server/security/hackingAttempts.test.ts`** — “red team” style checks: malformed emails, oversize API query params, IDOR-style `assertOwnsChild`, session/password/token abuse patterns, rate-limit bursts, and `MemoryStorage` lookups with injection-like strings (DB uses parameterized queries; no live penetration of external hosts).
- Client hooks use **MSW** where applicable (`test/setup.ts`).

---

## Manual QA & beta

| Doc | Use |
| --- | --- |
| **[docs/INTEGRATION.md](./docs/INTEGRATION.md)** | End-to-end smoke: auth → profile → tablet → logs → assessment |
| **[docs/VISUAL_QA.md](./docs/VISUAL_QA.md)** | **Route-by-route** visual checklist (logo, layouts, themes) |
| **[docs/BETA_TESTING.md](./docs/BETA_TESTING.md)** | Beta cohort structure and feedback template |

---

## Documentation index

| File | Contents |
| ---- | -------- |
| **README.md** (this file) | Project hub |
| **[ARCHITECTURE.md](./ARCHITECTURE.md)** | System diagram & display guidelines |
| **[docs/TESTING.md](./docs/TESTING.md)** | Vitest commands, stress suite, functional logs |
| **[docs/VOICE.md](./docs/VOICE.md)** | Voice enrollment, TTS modes, `VOICE_TTS_SERVICE_URL` proxy |
| **[docs/VOICE_COQUI_STACK.md](./docs/VOICE_COQUI_STACK.md)** | Coqui XTTS v2 microservice (~85–90% commercial-like OSS path) |
| **[docs/VOICE_ELITE.md](./docs/VOICE_ELITE.md)** | Streaming TTS, prosody, latent cache, scaling notes |
| **[docs/INTEGRATION.md](./docs/INTEGRATION.md)** | Integration contract & smoke checklist |
| **[docs/SECURITY.md](./docs/SECURITY.md)** | Security levels & verification |
| **[docs/OPERATIONS.md](./docs/OPERATIONS.md)** | Host security, pen tests, safety ops |
| **[docs/BETA_TESTING.md](./docs/BETA_TESTING.md)** | Beta protocol |
| **[docs/VISUAL_QA.md](./docs/VISUAL_QA.md)** | Visual regression checklist |
| **[docs/RESEARCH_ROADMAP.md](./docs/RESEARCH_ROADMAP.md)** | Research & innovation backlog |
| **[docs/BACKLOG.md](./docs/BACKLOG.md)** | AUX / TODO completion matrix |

---

## Project structure

```
HelpAccessible/
├── client/                 # React app (Vite root)
│   ├── public/             # favicon.svg, static assets
│   └── src/
│       ├── components/     # AppLogo, PolkaBackground, layouts, UI
│       ├── hooks/
│       ├── lib/
│       └── pages/
├── server/                 # Express, routes, storage, security
├── shared/                 # Drizzle schema, routes, config, tests
├── migrations/             # Optional raw SQL
├── test/                   # Vitest setup (MSW, etc.)
├── docs/                   # Deep-dive documentation
├── drizzle.config.ts
├── vite.config.ts
└── package.json
```

---

## Common commands

```bash
npm run dev        # Dev server + Vite (see package.json for PORT)
npm run check      # TypeScript
npm test           # Full Vitest suite
npm run test:watch
npm run db:push    # Push Drizzle schema to Postgres
npm run build      # Production bundle
npm start          # Run production build (see package.json)
```

---

## Troubleshooting

| Symptom | What to check |
| --------|---------------|
| **“Failed to fetch”** | `npm run dev` running; correct origin; no mixed-content blocking HTTPS API from HTTP page. |
| **Port in use** | `PORT=5001 npm run dev` (or any free port). |
| **DB errors** | `DATABASE_URL` correct; database reachable; `npm run db:push` run once. |
| **Redirect to `/login`** | Session expired or cookie blocked; sign in again. |
| **401 spam in logs when logged out** | Expected for `/api/auth/me` — client treats as signed-out; see INTEGRATION. |
| **Password reset email missing** | Set **`EMAIL_FROM`** plus **`SMTP_HOST`** (or **`SMTP_URL`**) or **`RESEND_API_KEY`**. In **development**, if mail isn’t configured, the **OTP is printed in the server console**. |

---

## Production build & run

```bash
npm run build
npm start
```

Serve behind HTTPS termination at your reverse proxy; set **`NODE_ENV=production`**, **`DATABASE_URL`**, and secrets. Configure **`PUBLIC_APP_URL`** for correct password-reset links.

---

## License

MIT (see **package.json** / repository policy).

---

*Last expanded for immersive onboarding: features, env, security, testing, QA, and doc map.*
