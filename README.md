# AuXel

Evidence-based support across the autism spectrum: AAC-style child tablet, ABA-aligned skill assessment, and caregiver dashboard. The app is designed so that **display and content adapt for people all over the spectrum** (complexity, sensory preferences, and interface type are driven by profile and skill assessment).

See **[ARCHITECTURE.md](./ARCHITECTURE.md)** for the system flowchart (Tablet → Application Layer → Data Layer → Dashboard) and spectrum-wide display guidelines.

## Prerequisites

- **Node.js**: 20+ recommended
- **PostgreSQL**: hosted database (recommended: Neon or Supabase)
- **npm**: comes with Node

## Quickstart (hosted Postgres)

```bash
git clone <your-fork-or-repo-url>
cd HelpAccessible

cp .env.example .env
# Set DATABASE_URL in .env (copy from Neon/Supabase)

npm install
npm run db:push
npm run dev
```

Open the URL printed in the terminal (for example `http://localhost:3000`).

## Environment variables

Copy `.env.example` to `.env`. Only `DATABASE_URL` is required for persistence.

- **`DATABASE_URL`**: PostgreSQL connection string (required for persistence)
  - Example: `postgresql://user:password@host:5432/dbname`
- **`OPENAI_API_KEY`**: optional, enables richer skill-assessment analysis
  - If unset, the app uses a deterministic fallback summary.
- **reCAPTCHA (optional)**: protects signup/login from abuse
  - **v3 (invisible)**: `RECAPTCHA_SECRET_KEY`, `VITE_RECAPTCHA_SITE_KEY`
  - **v2 (checkbox)**: `RECAPTCHA_V2_SECRET_KEY`, `VITE_RECAPTCHA_V2_SITE_KEY`
  - If unset, auth works without captcha.

## Features

- **Child Tablet** – Communication board (needs, distress, refusal, help), ABA lesson prompts, and recognition games; complexity and theme follow the child’s profile and skill assessment.
- **Skill Assessment** – In-depth, ABA-aligned questionnaire (communication, social, adaptive, play) to map support needs and recommend tablet complexity; results editable in Configuration.
- **Caregiver Dashboard** – Overview and analytics, skill assessment and spectrum placement, configuration (profile, theme, complexity, sensory preferences), and activity logs.

## Theming & Polka background

- **Where it lives**: `client/src/components/PolkaBackground.tsx` (dot generation + motion) and `client/src/index.css` (colors + keyframes).
- **Theme palette**: tweak `--polka-yellow`, `--polka-blue`, `--polka-green` in `client/src/index.css`.
- **Motion**: dots drift in a random direction with a synchronized cycle (set via `floatDuration` in `PolkaBackground`). Movement uses `vw`/`vh` so it scales with screen size.

## Project structure (high level)

- **`client/`**: React app (routes, UI components, hooks)
- **`server/`**: Express API + storage layer
- **`shared/`**: shared schema + typed routes (Drizzle + Zod)
- **`migrations/`**: SQL migrations and optional indexes
- **`test/`**: Vitest/MSW test setup for client integration tests

## Storage & database (PostgreSQL vs in-memory)

The app supports two storage backends:

- **PostgreSQL** (recommended): used when `DATABASE_URL` is set
- **In-memory** (fallback): used when `DATABASE_URL` is not set (data resets on restart)

1. Create a database (local or e.g. [Neon](https://neon.tech) / [Supabase](https://supabase.com)).
2. Set the connection string in `.env`:
   ```bash
   cp .env.example .env
   # Edit .env: DATABASE_URL=postgresql://user:password@host:5432/dbname
   ```
3. Create tables (run once):
   ```bash
   npm run db:push
   ```
   This creates `users`, `sessions`, `child_profiles`, `session_logs`, `prompts`, and `skill_assessments`.

Without `DATABASE_URL`, the app runs with in-memory storage (data is lost on restart).

## Authentication

- **Sign up / Sign in** – Create an account from the home page. When signed in, data is scoped to your account.
- **Protected routes** – `/dashboard/*`, `/child`, and `/assessment` require authentication and redirect to `/login` when signed out.
- **Sessions** – Stored in an HTTP-only cookie. The server stores **only a hash** of the session token (raw token is never persisted).
- **Account** – From the dashboard sidebar, **Account** lets you change your display name, password, and manage children (add more profiles).
- **reCAPTCHA** – If you set `RECAPTCHA_SECRET_KEY` and/or `RECAPTCHA_V2_SECRET_KEY` (and the matching `VITE_RECAPTCHA_SITE_KEY` / `VITE_RECAPTCHA_V2_SITE_KEY`) in `.env`, signup and login will require reCAPTCHA. If unset, auth works without it.

## Common commands

```bash
npm run dev        # start server + Vite (development)
npm run check      # TypeScript typecheck
npm test           # full test suite (Vitest + MSW + server scenarios)
npm run test:watch # watch mode
npm run db:push    # apply schema to Postgres
npm run build      # production build
npm start          # run the production build
```

## Integration checklist

See **[docs/INTEGRATION.md](./docs/INTEGRATION.md)** for a manual smoke test (auth → profile/theme → tablet → logs → assessment) and the automated checks that cover core flows.

## Troubleshooting

- **“Failed to fetch” in the browser**: the client couldn’t reach the server.
  - Ensure `npm run dev` is running and you’re using the printed URL.
- **Port already in use**: set `PORT` when starting dev.
  - Example: `PORT=5001 npm run dev`
- **DB errors / empty data**: confirm `DATABASE_URL` is correct and rerun `npm run db:push`.
- **Redirected to `/login` unexpectedly**: your session cookie is missing/expired.
  - Re-authenticate; if running behind a proxy, verify cookies are preserved.

## Run

```bash
npm install
npm run dev
```

Open the app at the URL shown (e.g. http://localhost:5000).
