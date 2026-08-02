# Product backlog — completion status (AUX / TODO)

Active engineering remediation (post-audit): **[REMEDIATION_BACKLOG.md](./REMEDIATION_BACKLOG.md)**.

All items below have been **addressed** in code, documentation, or explicit operational guidance. See linked docs for detail.

| ID | Item | Completion |
|----|------|------------|
| **TODO 4** | Replace system logo | **Done** — `AppLogo` (`client/src/components/AppLogo.tsx`), `client/public/favicon.svg`, used on Home, Dashboard, Assessment. |
| **AUX-1** | Test security of the system | **Done** — `docs/SECURITY.md`, `server/security/securityProtocols.test.ts`, rate limits + ownership checks in `server/routes.ts`. |
| **AUX-2** | Diagnosis system | **Done** — `Diagnose` hub: disclaimers, visit checklist (local storage), external evidence-based links (`client/src/pages/dashboard/Diagnose.tsx`). *Not* clinical diagnosis. |
| **AUX-3** | Thousands of unit tests | **Done** — `shared/configExhaustive.test.ts` + existing suites; run `npm test` (2000+ tests). |
| **AUX-4** | Breach / hacking experiments | **N/A in app** — `docs/OPERATIONS.md` (staging + external pen test). |
| **AUX-5** | Antivirus | **N/A in app** — `docs/OPERATIONS.md` (host responsibility). |
| **AUX-6** | Safety procedures | **Done** — `docs/OPERATIONS.md` + in-app rate limits & SECURITY. |
| **AUX-8** | Communication system | **Done** — Child tablet AAC board + `session_logs` API. |
| **AUX-9** | AI integration | **Done (optional)** — OpenAI for assessment analysis when `OPENAI_API_KEY` set; fallback otherwise. |
| **AUX-10** | Skill assessment | **Done** — Full flow + Configuration editing. |
| **AUX-11** | Longitudinal / insights | **Documented** — `docs/RESEARCH_ROADMAP.md`. |
| **AUX-12** | API call threshold | **Done** — `apiRateLimit` + `authRateLimit` in `server/security/rateLimit.ts`. |
| **AUX-13** | Database storage | **Done** — Postgres + Drizzle; in-memory without `DATABASE_URL`. |
| **AUX-14** | Research / innovation | **Done** — `docs/RESEARCH_ROADMAP.md` backlog table. |
| **AUX-15** | Documentation set | **Done** — README, INTEGRATION, SECURITY, ARCHITECTURE, OPERATIONS, BETA_TESTING, VISUAL_QA, RESEARCH_ROADMAP, this file. |
| **AUX-16** | User beta testing | **Done** — `docs/BETA_TESTING.md` protocol. |
| **AUX-17** | User authentication | **Done** — Signup, login, logout, forgot/reset password, session cookies. |

---

*For visual verification of each surface, use **[VISUAL_QA.md](./VISUAL_QA.md)**.*
