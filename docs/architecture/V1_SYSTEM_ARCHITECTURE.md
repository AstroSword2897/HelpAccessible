# AuXel V1 system architecture (first draft, SP-4a)

Status: **first draft** from the preliminary audit (`docs/architecture/V1_PRELIMINARY_AUDIT.md`) of `main` at
`f3ef6ff2`. It describes what is built, not what is planned. SP-15a turns it into the final architecture and adds the
performance budgets. Each statement is backed by the audit's evidence; finding numbers (F-n) point to the audit.

## 1. Shape

One TypeScript application (Express 5 server plus a React client built by Vite) does most of the work. Five
services sit beside it:

| Part | Role | How the app reaches it | When it is down |
|---|---|---|---|
| Main app (`server/`, `client/`, `shared/`) | All caregiver, therapist and child screens; 141 HTTP routes; the BLM, crisis engine, RAG, adaptive engine and safety gate | — | — |
| `aac-service` | AAC boards and tile ranking | `AAC_SERVICE_URL` (`server/aacServiceClient.ts`, `server/routes/registerAacProxyRoutes.ts`) | The client uses the bundled catalog (`client/src/hooks/use-aac-boards.ts:15`) |
| `inference-service` | Tile-ranking model, called by `aac-service` only | `INFERENCE_SERVICE_URL` (`aac-service/src/inferenceClient.ts`) | `aac-service` returns deterministic tiles (ADR 005) |
| `assessment-service` | Skill check scoring and storage, optional | `ASSESSMENT_SERVICE_URL`; routes switch to a proxy only when configured (`server/routes.ts:62`) | Proxy returns an error; the in-process path is used when the service is not configured |
| `auth-service` | Session verification, optional | `AUTH_SERVICE_URL` with `AUTH_VERIFY_VIA_SERVICE` (`server/routes/httpContext.ts:125-130`) | The request is marked as auth-service unavailable, not as an invalid session |
| `voice-service` | Cloned-voice text-to-speech | `VOICE_TTS_SERVICE_URL` | The tablet falls back to browser speech (`client/src/pages/child/ChildTablet.tsx:540-556`) |

Data stores:
- **PostgreSQL** holds everything durable: 77 Drizzle tables in `shared/` and 88 SQL migrations.
- **Redis** holds the session store, the behaviour pipeline cache and the outbox relay's event stream (`server/events/outboxRelay.ts`, `server/behaviorPipelineCache.ts`), and readiness checks it (`server/readiness.ts`). Most features run without it, but the sign-in, reset and PIN rate limits require it outside tests and answer 503 when it is down (`server/security/rateLimit.ts:76`, `135-196`). So in production, Redis is required for signing in.

## 2. The child's tablet (Talk first)

- **A tap.** `handleBoardHotspot` (`ChildTablet.tsx:569`) applies a per-tile cooldown, queues a
  `communication_tap` event (`:590`) and writes a session log without waiting for it (`:597`). Speech is
  dispatched separately (`speakPhrase`, `:511-560`). Neither speech nor the board waits on the server.
- **Can the adaptive engine silence Talk?** No. The UI contract fixes `communicationAlwaysAvailable` to `true`
  (`shared/adaptive/uiContract.ts:47`). With no contract, the default actions include `communicate`
  (`ChildTablet.tsx:269`).
- **Events.** Events queue per child in localStorage, up to 2,000 (`client/src/hooks/use-tablet-events.ts:25`).
  They flush in batches of 25 with backoff, and keep a separate list of failed events.
- **Offline.** Once loaded, Talk works offline. A cold start with no network does not work in the web build,
  because there is no offline app shell (F-3). There is no native project yet (F-17).
- **One large component.** Talk shares `ChildTablet.tsx` (1,316 lines) with the Learn, Play and My World panels
  and the adaptive wiring (F-19). The A-23 and A-24 boundaries hold today by code discipline and tests
  (`ChildTablet.talkNeverWaits.test.tsx`, `talkIndependence.test.ts`), not by module separation.

## 3. Requests, sessions and access

- **Middleware order.** Requests pass, in order:
  1. `/health` and `/ready`;
  2. the session middleware;
  3. the API rate limit;
  4. the route modules (`server/routes.ts:37-46`).

  The session lookup runs before the rate limit (F-10).
- **Sessions.** Tokens are 32 random bytes in hex (`server/sessionStore.ts:85`). A password change ends every
  other session (`server/routes/registerAuthRoutes.ts:217-237`).
- **Cookie parsing.** It throws on a malformed cookie, and every API request then fails (F-4).
- **Access to child data.** It goes through `assertChildAccess` (`server/security/childAccess.ts:12`). Most
  routes take the child id from the query or body (F-9).
- **Rate limits.** They key on `req.ip` with one trusted proxy (`server/index.ts:59`,
  `server/security/rateLimit.ts:39`).

## 4. Behaviour, safety and recommendations

- **Pipeline.** Tablet events and ABC entries feed the BLM (`shared/behavior/`). The BLM's outputs pass the
  instructional safety gate (`shared/instructional-safety/`) before a caregiver sees them.
- **Signed pairs.** In production only BCBA-signed pairs show, and the gate fails closed
  (`server/behavior/signedPairs.ts:69-92`). No pair is signed yet (F-6).
- **Strategy registry.** It records approvals that nothing shows took place (F-11).
- **RAG.** It annotates and never selects (A-10). It reads only permitted, in-date sources by full-text and
  reviewed tags (`server/rag/evidenceIndex.ts:171-222`). Its flag is off in V1.0.
- **Crisis.** Events are unique per child and trigger while open (`migrations/018_crisis_events.sql:21-23`).
  Alert retries and reminders claim each attempt before sending (`server/crisisAlerts.ts:178`, `248`).

## 5. Background work

The web process runs every scheduler itself (`server/index.ts`):
- the crisis sweep, alert retries and reminders;
- rule effectiveness, which takes a lock;
- evidence weights;
- the object and voice deletion sweeps;
- the outbox relay.

Several instances are safe for alerts (atomic claims) and crisis events (unique index). The sweep's cost grows with
the number of families and with the number of instances (F-8).

## 6. Data lifecycle

- **Account deletion** revokes sessions, deletes rows in one transaction, then deletes stored objects and voice
  embeddings, retrying failures from pending tables (`server/accountDeletion/deleteAccount.ts`). A system test
  keeps every `child_id` table covered (`test/system/account-deletion.system.test.ts:54-76`).
- **Migrations** apply in name order (`scripts/migrate.sh`). 69 of 88 have no down migration (F-1), and one number
  is used twice (F-2).

## 7. Release control

- `release/v1.0.features.json` sets 8 features, all off; `shared/featureRegistry.ts` defines them.
  `release:manifest` checks production defaults against the file.
- The evidence ledger (48 criteria) and the board (115 tasks) exist. No criterion is at its required level (F-18).
- Branch protection is unavailable on the current GitHub plan (F-12). That shapes how approvals can be verified
  (AVAS-5).

## 8. Open for SP-15a

- Performance budgets and the measurement method for each (Talk tap-to-speech, cold start, main query p95,
  concurrent families).
- Query plans (`EXPLAIN`) for the main read paths, starting with RAG retrieval (F-13) and the crisis sweep (F-8).
- The offline app shell or native shell decision (F-3, F-17, SP-12a).
