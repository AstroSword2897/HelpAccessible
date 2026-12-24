## AuXel Integration Contract

> **Historical (master audit DOC-01, 2026-11).** This contract predates the behaviour engine, the tablet event pipeline (`tablet_events` / `behavior_events` with outbox), crisis and the sidecar services. For the current system see [ARCHITECTURE.md](../ARCHITECTURE.md), [docs/BEHAVIORAL_LEARNING.md](BEHAVIORAL_LEARNING.md) and the system map in [docs/audit/MASTER_AUDIT_2026-11.md](audit/MASTER_AUDIT_2026-11.md) (Part II.8). The security invariants and smoke checklist below remain useful but are not complete.

This document describes how the major features of AuXel fit together and how to validate that everything works after changes.

It is split into:

- **Feature surfaces & data flow**
- **Security invariants**
- **Manual smoke checklist (end‑to‑end)**
- **Automated checks (tests & typechecking)**

---

## Feature surfaces

- **Auth**
  - Signup / login / logout
  - Forgot password (`/forgot-password` → email **6-digit OTP** (2 min) → verify → new password; optional `/reset-password?token=…` if using a link)
  - Session cookie (`auxel_session`) with hashed token stored server‑side
  - `/api/auth/me` for current user + children
- **Child Profile & Theming**
  - Profile fields: name, avatar, theme (`playful`/`calm`), complexity level, interface type, sensory preferences
  - Configuration page updates profile via `/api/child-profile` (GET/PUT)
  - Theme is applied globally via `ThemeSync` and `PolkaBackground`
- **Child Tablet**
  - Routes: `/child`
  - Modes: Talk (AAC board), Learn (prompts), Play (games)
  - Writes session logs for communication, prompts, and games
- **Skill Assessment**
  - Route: `/assessment`
  - Multi‑domain questionnaire; submits to `/api/skill-assessment`
  - Recommended complexity written to profile and used by tablet
  - Optional AI analysis (if `OPENAI_API_KEY` set)
- **Dashboard**
  - Routes: `/dashboard/*`
  - Overview: charts over `session_logs` and assessment results
  - Logs: paginated activity table over `session_logs`
  - Configuration: profile + spectrum placement + recommended complexity
  - Account: display name, password, children management
  - Diagnose: additional caregiver tools

---

## Data flow (high level)

At a high level:

```mermaid
flowchart TD
  childTablet["Child Tablet (Talk/Learn/Play)"]
  skillAssessment["Skill Assessment"]
  dashboard["Caregiver Dashboard"]

  api["Express API / routes.ts"]
  storage["Storage (DatabaseStorage | MemoryStorage)"]
  db["PostgreSQL (users, sessions, child_profiles, prompts, session_logs, skill_assessments)"]

  childTablet -->|logs events| api --> storage --> db
  skillAssessment -->|submit + analyze| api
  dashboard -->|read + update profile & logs| api
```

- **Child tablet** sends interaction events → `session_logs` via API.
- **Skill assessment** writes scores & recommended complexity → `skill_assessments` and updates `child_profiles`.
- **Dashboard** reads from `child_profiles`, `session_logs`, and `skill_assessments` and can update `child_profiles`.

When `DATABASE_URL` is **not** set, `MemoryStorage` is used and data is kept only in memory for the process lifetime.

---

For a structured breakdown of controls and manual/automated verification steps, see **[SECURITY.md](./SECURITY.md)** (levels L1–L4).

- **[VISUAL_QA.md](./VISUAL_QA.md)** — route-by-route visual checklist after UI changes.
- **[BETA_TESTING.md](./BETA_TESTING.md)** — beta cohort protocol.
- **[OPERATIONS.md](./OPERATIONS.md)** — host security and pen-test guidance.

## Security invariants

- **Sessions**
  - Session token is generated server‑side and sent in an HTTP‑only cookie.
  - Only **`hashToken(token)`** is stored in the database; raw token is never persisted.
  - `getSessionByToken` always compares using the **hashed** token and checks expiry.
  - Expired sessions are cleaned up periodically via `deleteExpiredSessions`.
- **Auth enforcement**
  - All child‑specific and assessment endpoints require a valid session:
    - `/api/child-profile`
    - `/api/session-logs`
    - `/api/prompts`
    - `/api/skill-assessment`
    - `/api/assessment/analyze`
  - When not signed in, these routes return **401** and the client redirects to `/login`.
- **Protected routes on the client**
  - `/child`, `/assessment`, and all `/dashboard/*` routes are wrapped in `ProtectedRoute` and only render when `useAuth` reports an authenticated user.

---

## Manual smoke checklist (hosted Postgres)

Use this checklist when setting up the project or after significant changes.

### 1. Auth

1. Start the app with `npm run dev` and ensure `DATABASE_URL` is set and migrated via `npm run db:push`.
2. Visit `/signup`, create an account.
3. Verify:
   - You are redirected to `/dashboard` (or another authenticated page).
   - Network panel shows `POST /api/auth/signup` followed by `GET /api/auth/me` status 200.
4. Use the **Account** page to change your display name; refresh and confirm it persists.
5. Click **Sign out**; confirm:
   - You are redirected to `/login` or `/`.
   - Visiting `/dashboard` or `/child` now redirects to `/login`.

### 2. Profile & theme

1. While signed in, go to **Dashboard → Configuration**.
2. Change:
   - Child name.
   - Visual theme (Playful vs Calm).
   - Complexity level.
3. Save configuration.
4. Refresh the page and confirm the updated values persist.
5. Navigate back to **Home**:
   - Check that the background and card colors match the selected theme.

### 3. Tablet logging

1. From the dashboard sidebar, click **Launch Tablet** (or visit `/child`).
2. In **Talk** mode, tap a few AAC buttons (needs / distress / help).
3. Switch to **Learn** and complete or attempt a few prompts.
4. Switch to **Play** and complete at least one game round.
5. Go to **Dashboard → Activity Logs**:
   - Confirm new log rows appear with appropriate timestamps and event types.
   - Use the pagination controls (Prev/Next) to ensure pages do not overlap and page sizes look correct.

### 4. Skill assessment

1. Visit `/assessment`.
2. Complete at least one domain (ideally the full questionnaire) and submit.
3. On the **results** screen:
   - Confirm domain scores are populated.
   - Confirm a support tier and recommended complexity are shown.
4. Click **Apply to profile**.
5. Return to **Dashboard → Configuration**:
   - Confirm the recommended complexity from the assessment is reflected in the profile.
6. Return to the **Child Tablet**:
   - Confirm the experience (options, prompts, games) feels consistent with the new complexity level.

---

## Automated checks

These commands should be run (and pass) before merging changes:

```bash
npm run check   # TypeScript typechecking
npm test        # Vitest (server scenarios + client hooks/components via MSW)
npm run verify:routes              # /health, /ready, /api stay JSON (not SPA HTML)
npm run check:instructional-all    # commit write-boundary + identifier greps
```

### What the tests cover

- **Type safety**
  - `npm run check` validates:
    - Shared schemas / routes (`shared/schema.ts`, `shared/routes.ts`)
    - Server code (`server/*`)
    - Client code and hooks (`client/src/**/*`)
- **Server scenarios (`shared/scenarios.test.ts`)**
  - Session token hashing behavior: only hashed tokens are stored; raw tokens are not.
  - Session expiration and deletion.
  - Session log pagination: `(childId, limit, offset)` returns the correct number of rows and pages do not overlap.
  - Isolation of child profiles between different users.
- **Client hooks & integration (Vitest + MSW)**
  - `client/src/hooks/use-child-profile.test.tsx`:
    - Fetches the child profile via `/api/child-profile`.
    - Updates the profile and verifies the UI sees the updated name (backed by MSW’s in‑memory profile).
  - `test/setup.ts`:
    - Configures MSW handlers for `/api/auth/me` and `/api/child-profile` so React Query hooks can be tested without a live backend.
- **Production gates (contract + functional)** — see [`docs/TESTING.md`](./TESTING.md#production-gate-tests-contract--functional):
  - `GET /health` liveness JSON vs `/ready` checks (`server/routing.test.ts`).
  - Learn & Play production hide (flag, dashboard nav, unavailable page, API `FEATURE_DISABLED`).
  - Talk remains on the tablet when the adaptive contract is `MINIMAL_OVERLOAD`.

### Test Inbox (Mailgun QA)

The dashboard **Test Inbox** tab and page were removed (owner request, 2026-12-08). The API routes (`/api/email/test-inbox*`) stay for QA scripts, synthetics and the CI test-inbox probe. They exist only when `NODE_ENV=development`; in production they are not registered (404). Read them with `curl` as a signed-in developer. Configure `EMAIL_FROM`, `MAILGUN_API_KEY`, `MAILGUN_DOMAIN`, and `MAILGUN_TEST_INBOX_RECIPIENT` (see `.env.example`). Trigger a password reset to that recipient, then Refresh inbox. HTML is never rendered into the page — body text / raw MIME / JSON payload only.

If you add new cross‑feature flows (e.g., new dashboard sections, additional tablet modes), update:

- This file’s **Feature surfaces** and **Manual smoke checklist**.
- Scenario tests in `shared/scenarios.test.ts` or new client tests under `client/src/**.test.tsx` to keep automated coverage aligned.

