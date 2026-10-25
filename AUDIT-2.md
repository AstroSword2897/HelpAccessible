# AUDIT-2: Boundary and Production-Readiness Verification

| | |
|---|---|
| **Audited commit** | `origin/main` @ `9af4902` ("Merge pull request #168", ESLint). AUDIT-1 was at `0d2cd17`. The only change in between is lint tooling (`eslint.config.js`, `scripts/ci-eslint-new.*`, `package*.json`, `ci.yml`); no audited file changed. |
| **Phase** | AUDIT (read-only) |
| **Date** | 2026-10-04 |
| **Artifacts written** | `AUDIT-2.md` (this file) and `code-review.csv` (12 rows: AUX-AUD-01…12), both untracked. No repository file was modified, nothing was committed, and every probe ran in the scratchpad or a scratch worktree. |

> **Verdict: NOT PRODUCTION READY.** Blocking gates: **G1 FAIL, G3 FAIL, G6 FAIL, G8 FAIL, G4 UNKNOWN**. G2, G5, G7, G9 and G10 are PARTIAL, not PASS. See §8. Severity labels describe individual findings; gates decide shipping. That no finding is labelled BLOCKER does **not** soften this verdict.

---

## 1. Narrative and method

**Question.** Can an untrusted client reach any internal service that handles child data without an authenticated, authorized boundary? And is the system deployable, recoverable and migration-safe?

**Answer, in short.**
1. **Through the edge:** in both Caddy configs, the real Caddy binary forwards `/api/aac/*` and `/api/inference/*` to the internal services **with the path unchanged**, skipping the monolith entirely. Today both services answer those paths with **404**, so **no child data is reachable from outside through the edge**. External exposure is **DISPROVED** for the current configs. Only an accidental path mismatch protects them: changing `handle` to `handle_path` would expose them.
2. **Inside the network:** three services that handle child data accept callers with **no credentials at all**:
   - **inference-service**, always;
   - **assessment-service**, always;
   - **aac-service**, under compose defaults and under any non-"production" environment name, `staging` included.

   The inference service returns a ranking learned from that **specific child's** usage, and the child pseudonyms are reversible because the HMAC key is a public constant.
3. **Test Inbox (AUD-02) holds in production:** any signed-in caregiver or therapist reads stored mail, including raw MIME. Child-mode sessions are blocked.
4. **Migrations:** 059 still fails on re-apply (AUD-03), and a second pass also **changes the schema** (AUD-12). No schema-version ledger exists.
5. **Deploy and recovery:**
   - nothing in the repo deploys or pushes an image;
   - nothing backs up or restores data;
   - the inference image's install step fails.

**Tools and environment.**
- Caddy v2.11.4 (local binary), Node 20.19.0 with vitest 4, Python 3.12.12.
- A throwaway venv with fastapi 0.142.2 and httpx 0.28.1.
- Postgres.app (throwaway databases `auxel_audit2_a` and `auxel_audit2_b`, since dropped) and local Redis.
- Docker Desktop **did not respond**, so nothing was verified inside a container image (stated wherever it matters).

**Method.**
- **Hallucination check first (§H):** every claim from AUDIT-1 and from the plan was re-checked against source or re-executed. Two were corrected.
- **Real binaries:** probes used the real Caddy binary, the real FastAPI app (TestClient and uvicorn), and the real aac and assessment `createApp` factories.
- **Real middleware:** the Test Inbox ran through the real `sessionMiddleware` + `childModeGate`, via `withRealSessionApp`.
- **Real database:** migrations ran on real Postgres using CI's exact sequence.
- **Fixtures:** the inference fixture model was built with the repo's own `FeaturePipeline` and `TileBaselineModel`.
- **No external email:** all Mailgun variables were unset, so nothing was sent.

**Evidence levels.** E0 = documentation, E1 = static code or config, E2 = executed locally, E3 = adversarial or negative-path execution. **No E3-staging or E4-production evidence exists**, because no such environment is described in the repository.

---

## 2. Updated finding table

AUX-AUD-01 to 07 keep their IDs. AUX-AUD-08 onward are new. "Annotation" means a row exists in `code-review.csv`.

| ID | Severity | Title | Evidence state | Level | Confidence | Location | AUDIT-2 status | Annotation |
|---|---|---|---|---|---|---|---|---|
| AUX-AUD-01 | HIGH RISK | Edge sends `/api/aac/*` to aac-service, skipping the monolith; AAC Talk returns 404 when `AAC_VIA_SERVICE` is on | VERIFIED | E2 | HIGH | `deploy/caddy/Caddyfile:8-10` (also `Caddyfile.host:5-7`) | **Re-confirmed**, this time against the real aac app (404). Scope widened: `Caddyfile.host` has the same route, which AUDIT-1 missed. Corroborated by the earlier `docs/audit/AAC_HTTP_PROBES.md` (2026-09-20, E0), which already listed "Stop Caddy skipping Node for /api/aac/*" as follow-up, so this is a **known issue that was never fixed**. | yes |
| AUX-AUD-02 | MEDIUM | Dev-only Test Inbox API is live in production for any signed-in account | VERIFIED | E3 | HIGH | `server/routes/registerMailRoutes.ts:98-140` | **Re-confirmed and extended:** therapists also read it; `?raw=1` returns the raw .eml; behaviour is identical in development and production; child mode → 403 | yes |
| AUX-AUD-03 | MEDIUM | Migration 059 can't be re-applied | VERIFIED | E2 | HIGH | `migrations/059_assessment_item_bank.sql:20-35` | **Re-confirmed** (pass 2: 69 ok, 1 fail) | yes |
| AUX-AUD-04 | MEDIUM | Grafana `admin/admin` reachable via an edge listening on all interfaces | VERIFIED | E1+E2 | MEDIUM | `docker-compose.yml:220-221, 135-136` | **Routing upgraded to E2:** TLS edge with `Host: grafana.localhost` reached the Grafana upstream. Credentials still E1; Grafana itself not run (no Docker) | yes |
| AUX-AUD-05 | MEDIUM | aac-service fails open under compose defaults | VERIFIED | E2 | HIGH | `aac-service/src/serviceAuth.ts:36-38` | **Re-confirmed and extended:** startup matrix shows `NODE_ENV=staging` also runs unauthenticated on 0.0.0.0; only the exact value `production` (in `NODE_ENV` or `AUXEL_ENV`) fails closed | yes |
| AUX-AUD-06 | IMPROVEMENT | Webhook has no timestamp window or replay cache | VERIFIED (impact corrected) | E1 | MEDIUM | `server/mailgun.ts:117-138` | **Corrected (see §H):** the "duplicate rows / status rollback" impact is DISPROVED on Postgres, where a unique index rejects the replay with a 500 | yes (row rewritten, marked "corrected in AUDIT-2") |
| AUX-AUD-07 | IMPROVEMENT | Committed venv, legacy zip, named voice transcript | VERIFIED | E1+E2 | HIGH | `inference-service/.venv-inference/` and others | **Re-confirmed:** 451 venv files; zip has 253 regular files (AUDIT-1's "390" counted every `unzip -l` entry, directories included); 0 secret patterns in zip files or its embedded git history | yes |
| **AUX-AUD-08** | MEDIUM | inference-service has no authentication; anonymous callers get child-specific rankings and can force reloads and evictions | VERIFIED | **E3** | HIGH | `inference-service/main.py:82-132` | **New.** Not reachable externally via the edge today (404, E2); reachable directly | yes |
| **AUX-AUD-09** | MEDIUM | Child pseudonyms use a public default HMAC key with no production enforcement; reversible by enumeration | VERIFIED | E2 | HIGH | `mlplatform/etl/child_hash.py:10-17`, `server/observability/telemetryIds.ts:8-11` | **New** | yes |
| **AUX-AUD-10** | MEDIUM | inference-service image install step fails (`pip install -e ./mlplatform`, flat-layout error) | VERIFIED (local) | E2 | MEDIUM | `inference-service/Dockerfile:5`, `.github/workflows/inference-service-ci.yml:24` | **New.** Not reproduced in-container (no Docker); CI run state UNKNOWN | yes |
| **AUX-AUD-11** | MEDIUM | assessment-service has no service authentication: anonymous write and read of any child's assessment | VERIFIED | E3 | HIGH | `assessment-service/src/app.ts:16-21` | **New.** Loopback bind is the only control; default port 4003 collides with inference | yes |
| **AUX-AUD-12** | MEDIUM | A fresh migration pass leaves the app role without grants on `assessment_responses` and `shadow_scores`; CI can't detect it (superuser) | VERIFIED (structure); impact UNKNOWN (production role) | E2 | MEDIUM | `migrations/064_assessment_item_versioning.sql:1284-1285`, `060:43-56` | **New** | yes |

**Reviewed in AUDIT-2, no new finding.**
- Crisis `acknowledge`, `escalate` and `resolve` routes: the sweep flagged them as "no auth", but they're guarded inside the `transition()` factory (`server/registerPhase4Routes.ts:888+`: `requireAuth` + `assertOwnsChild` or therapist link). Sweep false positive.
- Edge path-traversal attempts (`../`, `..%2f`, `%2e%2e`): Caddy matches on the cleaned path, so all were routed to the monolith, never to a service.
- `test:system` on a freshly migrated database: **7 files, 18 tests passed**.

---

## 3. Updated gate table

| Gate | Status | Change vs AUDIT-1 | Evidence | Level | Confidence | Verification |
|---|---|---|---|---|---|---|
| G1 AuthN/AuthZ | **FAIL** | PARTIAL → FAIL | Three child-data services accept unauthenticated callers (AUD-08, AUD-11, and AUD-05 under compose or any non-"production" environment), violating the PO invariant. AUD-02 cross-household mail read. Monolith child authorization sweep clean | E2/E3 | HIGH | Executed |
| G2 Data integrity | PARTIAL | — | AUD-03 re-apply failure; AUD-12 schema drift between passes; no schema ledger (VERIFIED_ABSENT); 070 one-shot marker works | E2 | HIGH | Executed |
| G3 Secrets/config | **FAIL** | PARTIAL → FAIL | Environment separation not enforced: `staging` fails open (AUD-05); public default HMAC key with no enforcement (AUD-09); Grafana default credentials (AUD-04). gitleaks in CI; `.env` untracked | E1/E2 | HIGH | Executed |
| G4 Recovery | **UNKNOWN** | — | Backup and restore scripts NOT_FOUND; the runbook is a post-restore checklist only (E0); no drill, no RPO/RTO | E0 | LOW | Not run (nothing to run) |
| G5 Critical flows | PARTIAL | — | 4251 unit and 18 system tests pass; AAC via-service broken at the edge (AUD-01); assessment writes at risk under a non-superuser role (AUD-12) | E2 | MEDIUM | Executed |
| G6 Deploy/rollback | **FAIL** | — | No IaC, deploy workflow or registry push (NOT_FOUND); only aac's image is built in CI (`:ci`, not pushed); inference image install fails (AUD-10); no merge enforcement. #168 was merged before `gate-v` and `migration-rollback` existed, contrary to the plan's merge sequence | E1/E2 | HIGH | Partial |
| G7 Observability | PARTIAL | — | promtool rule tests in CI (E1); alerts not shown to fire end to end; telemetry child hashes reversible (AUD-09) | E1 | MEDIUM | Not re-run |
| G8 Security/privacy | **FAIL** | PARTIAL → FAIL | Pseudonymisation **DISPROVED** as a control (AUD-09, reversal executed); AUD-02; personal data in history (AUD-07) | E2 | HIGH | Executed |
| G9 Side-effect safety | PARTIAL | — | AUD-06 corrected: exact replays rejected by a unique index (as a 500); outbox and crisis retry tests pass | E1/E2 | MEDIUM | Partial |
| G10 Ownership/IR | PARTIAL | — | On-call runbook; PagerDuty and Slack receivers configured (E0/E1); no named owners or rotation | E0/E1 | LOW | Not run |

The three changes to FAIL rest on **new executed evidence** (unauthenticated child-data services, a fail-open `staging`, reversed pseudonyms). None is a reinterpretation of an AUDIT-1 finding.

---

## 4. Exact commands executed (in order, with observed results)

Paths: `$S` is the session scratchpad and `$W=$S/wt-k`, a detached worktree at `9af4902`. The probe scripts are reproduced in Appendix B, so every step can be re-run.

| # | Command | Observed result |
|---|---|---|
| 1 | `git fetch origin && git log -1 origin/main` | `9af4902 Merge pull request #168` |
| 2 | `git diff --stat 0d2cd17 origin/main` | 6 files, all lint tooling |
| 3 | `git -C $W checkout --detach origin/main` | worktree at 9af4902 |
| 4 | `grep -nE 'add_middleware\|middleware\|Depends\|Security\|APIKey\|Header\\(\|token\|Authorization' inference-service/{main,cache,model_store}.py` | **no matches** |
| 5 | `git grep -nE 'predict/tiles\|predict/symbols\|cache/invalidate\|:4003\|INFERENCE_SERVICE_URL'` | only caller: `aac-service/src/inferenceClient.ts:43`; **also found `deploy/caddy/Caddyfile.host`** |
| 6 | `python3 -m venv $S/venv-a2 && pip install -r inference-service/requirements.txt -e mlplatform` | **fails:** "Multiple top-level packages discovered in a flat-layout" (AUD-10) |
| 7 | `pip install -r inference-service/requirements.txt` (repo root on `PYTHONPATH`) | fastapi 0.142.2, httpx 0.28.1 |
| 8 | `$S/venv-a2/bin/python a2/inference_probe.py $W` | exit 0; results in §5-B |
| 9 | `caddy validate` on the 4 derived configs (`Caddyfile`/`Caddyfile.host` × http/tls; only ports and upstreams swapped) | all "Valid configuration" |
| 10 | `node a2/markers.mjs a2/upstream.jsonl`, then `a2/edge_probe.sh <cfg> http 18080` per config | results in §5-A |
| 11 | TLS variant: `curl -sk --resolve localhost:18443:127.0.0.1 https://localhost:18443/…` | aac → AAC-SERVICE, inference → INFERENCE, grafana host → GRAFANA; HTTP → **308** to https |
| 12 | Chain: uvicorn `main:app` :18403 (fixture model) + `tsx a2/aac_serve.ts` :18402 + caddy (`Caddyfile.http`) | through the edge: inference **404**, aac **404**; direct: inference **200 child-2 ranking**, aac **200** |
| 13 | `npx vitest run audit-probes/audit2.probe.test.ts` (`AUDIT2_OUT=a2/node_probe.json`) | 6 passed; results in §5-C/D |
| 14 | `createdb auxel_audit2_a; drizzle-kit push --force; for f in migrations/*.sql (skip _down) psql -v ON_ERROR_STOP=1` | pass 1: 70 files, 0 errors |
| 15 | `pg_dump --schema-only`; pass 2 (continue past errors); `pg_dump`; `diff` | pass 2: 69 ok, 1 failed; schema diff = new GRANTs (§5-E) |
| 16 | `createdb auxel_audit2_b`; single pass; catalog `relacl` query | app role lacks grants on `assessment_responses` and `shadow_scores` |
| 17 | `npm run test:system` (`DATABASE_URL=…auxel_audit2_b`, local Redis) | **7 files, 18 tests passed** |
| 18 | Inventory `git ls-files` / `grep` (IaC, workflows, Dockerfiles, health, backup/restore, runbooks) | §5-F |
| 19 | `node a2/surface.mjs $W > a2/surface.tsv` | 143 monolith route rows (Appendix A) |
| 20 | Schema and index check for AUD-06: `pg_indexes` on `email_delivery_events` | unique index on `provider_event_id` exists, so AUD-06 corrected |
| 21 | Annotation reference check: every `file:line` in `code-review.csv` | 18 refs, 0 problems |
| 22 | Cleanup: `dropdb auxel_audit2_a auxel_audit2_b`; remove probes, venv and markers | see the end of this document |

---

## 5. Exact negative-path results

### 5-A Edge (real Caddy; upstreams replaced by markers that log path and auth-header *presence*)

| Config | Request | Host | Status | Upstream saw | Auth header forwarded |
|---|---|---|---|---|---|
| Caddyfile | `GET /api/aac/v1/boards?childId=1` | localhost | 200 | AAC-SERVICE saw `/api/aac/v1/boards?childId=1` | none |
| Caddyfile | `GET /api/aac/v1/tablet-events?childId=1` | localhost | 200 | AAC-SERVICE saw `/api/aac/v1/tablet-events?childId=1` | none |
| Caddyfile | `POST /api/inference/v1/predict/tiles` | localhost | 200 | INFERENCE saw `/api/inference/v1/predict/tiles` | none |
| Caddyfile | `POST /api/inference/warmup` | localhost | 200 | INFERENCE saw `/api/inference/warmup` | none |
| Caddyfile | `POST /api/inference/v1/cache/invalidate?child_id_hash=x` | localhost | 200 | INFERENCE saw `/api/inference/v1/cache/invalidate?child_id_hash=x` | none |
| Caddyfile | `POST /warmup` | localhost | 200 | MONOLITH saw `/warmup` | none |
| Caddyfile | `POST /v1/predict/tiles` | localhost | 200 | MONOLITH saw `/v1/predict/tiles` | none |
| Caddyfile | `POST /v1/cache/invalidate?child_id_hash=x` | localhost | 200 | MONOLITH saw `/v1/cache/invalidate?child_id_hash=x` | none |
| Caddyfile | `POST /api/inference/../../v1/predict/tiles` | localhost | 200 | MONOLITH saw `/api/inference/../../v1/predict/tiles` | none |
| Caddyfile | `POST /api/inference/..%2f..%2fv1/predict/tiles` | localhost | 200 | MONOLITH saw `/api/inference/..%2f..%2fv1/predict/tiles` | none |
| Caddyfile | `POST /api/inference/%2e%2e/%2e%2e/v1/predict/tiles` | localhost | 200 | MONOLITH saw `/api/inference/%2e%2e/%2e%2e/v1/predict/tiles` | none |
| Caddyfile | `GET /api/children` | localhost | 200 | MONOLITH saw `/api/children` | none |
| Caddyfile | `GET /` | grafana.localhost | 200 | GRAFANA saw `/` | none |
| Caddyfile.host | `GET /api/aac/v1/boards?childId=1` | localhost | 200 | AAC-SERVICE saw `/api/aac/v1/boards?childId=1` | none |
| Caddyfile.host | `GET /api/aac/v1/tablet-events?childId=1` | localhost | 200 | AAC-SERVICE saw `/api/aac/v1/tablet-events?childId=1` | none |
| Caddyfile.host | `POST /api/inference/v1/predict/tiles` | localhost | 200 | INFERENCE saw `/api/inference/v1/predict/tiles` | none |
| Caddyfile.host | `POST /api/inference/warmup` | localhost | 200 | INFERENCE saw `/api/inference/warmup` | none |
| Caddyfile.host | `POST /api/inference/v1/cache/invalidate?child_id_hash=x` | localhost | 200 | INFERENCE saw `/api/inference/v1/cache/invalidate?child_id_hash=x` | none |
| Caddyfile.host | `POST /warmup` | localhost | 200 | MONOLITH saw `/warmup` | none |
| Caddyfile.host | `POST /v1/predict/tiles` | localhost | 200 | MONOLITH saw `/v1/predict/tiles` | none |
| Caddyfile.host | `POST /v1/cache/invalidate?child_id_hash=x` | localhost | 200 | MONOLITH saw `/v1/cache/invalidate?child_id_hash=x` | none |
| Caddyfile.host | `POST /api/inference/../../v1/predict/tiles` | localhost | 200 | MONOLITH saw `/api/inference/../../v1/predict/tiles` | none |
| Caddyfile.host | `POST /api/inference/..%2f..%2fv1/predict/tiles` | localhost | 200 | MONOLITH saw `/api/inference/..%2f..%2fv1/predict/tiles` | none |
| Caddyfile.host | `POST /api/inference/%2e%2e/%2e%2e/v1/predict/tiles` | localhost | 200 | MONOLITH saw `/api/inference/%2e%2e/%2e%2e/v1/predict/tiles` | none |
| Caddyfile.host | `GET /api/children` | localhost | 200 | MONOLITH saw `/api/children` | none |
| Caddyfile.host | `GET /` | grafana.localhost | 200 | MONOLITH saw `/` | none |

In every case Caddy **added no credential**; only `X-Forwarded-For` was present. Traversal variants never reached a service.

**Chained to real services (`Caddyfile`, http variant):** `POST /api/inference/v1/predict/tiles` → **404** `{"detail":"Not Found"}`; `/api/inference/warmup` → **404**; `/api/inference/v1/cache/invalidate` → **404**; `GET /api/aac/v1/tablet-events?childId=1` → **404** `Cannot GET`; `GET /api/aac/v1/boards` → **404**.
**Direct (no edge):** inference `/v1/predict/tiles` for child 2 → **200** `["drink","eat"]`, conf 0.5; aac `/v1/tablet-events?childId=1` → **200** `[]`.

### 5-B inference-service (FastAPI TestClient; fixture: child 1 tapped "eat" ×8, child 2 tapped "drink" ×8; **no headers sent**)

| Case | Request | Sent | Status | Body |
|---|---|---|---|---|
| anon-health | `GET /health` |  | **200** | {"status":"ok","model_loaded":false,"version":"0.1.0"} |
| anon-ready | `GET /ready` |  | **503** | {"detail":{"status":"not_ready","model_loaded":false,"feature_store":true}} |
| anon-metrics | `GET /metrics` |  | **200** | aac_inference_cache_hit_rate 0.0000 aac_inference_models_loaded 0  |
| anon-warmup | `POST /warmup` |  | **200** | {"status":"ok","models":["audit2-v1"],"idempotent":true} |
| anon-child1 | `POST /v1/predict/tiles` | {"childId":1,"boardId":"daily-activities","candidateTileIds"… | **200** | {"rankedTileIds":["eat","drink"],"confidence":0.5,"modelVersion":"audit2-v1","featureSnapshotHash":"2b777f02fc… |
| anon-child2 | `POST /v1/predict/tiles` | {"childId":2,"boardId":"daily-activities","candidateTileIds"… | **200** | {"rankedTileIds":["drink","eat"],"confidence":0.5,"modelVersion":"audit2-v1","featureSnapshotHash":"2b777f02fc… |
| anon-child-nodata | `POST /v1/predict/tiles` | {"childId":999,"boardId":"daily-activities","candidateTileId… | **200** | {"rankedTileIds":["drink","eat"],"confidence":0,"modelVersion":"audit2-v1","featureSnapshotHash":"2b777f02fc9b… |
| anon-symbols | `POST /v1/predict/symbols` | {"childId":1,"candidateSymbolIds":["a","b"]} | **200** | {"rankedSymbolIds":["a","b"],"confidence":0,"modelVersion":"symbols-passthrough","fallbackReason":"no_symbol_m… |
| anon-cache-invalidate | `POST /v1/cache/invalidate` | {"child_id_hash":"2bdf63f76e02a3d2"} | **200** | {"removed":1} |
| malformed-zero | `POST /v1/predict/tiles` | {"childId":0,"boardId":"daily-activities","candidateTileIds"… | **422** | {"detail":[{"type":"greater_than","loc":["body","childId"],"msg":"Input should be greater than 0","input":0,"c… |
| malformed-negative | `POST /v1/predict/tiles` | {"childId":-1,"boardId":"daily-activities","candidateTileIds… | **422** | {"detail":[{"type":"greater_than","loc":["body","childId"],"msg":"Input should be greater than 0","input":-1,"… |
| malformed-string | `POST /v1/predict/tiles` | {"childId":"abc","boardId":"daily-activities","candidateTile… | **422** | {"detail":[{"type":"int_parsing","loc":["body","childId"],"msg":"Input should be a valid integer, unable to pa… |
| malformed-huge | `POST /v1/predict/tiles` | {"childId":2^63 (9223372036854775808),"boardId":"daily-activities",… | **200** | {"rankedTileIds":["drink","eat"],"confidence":0,"modelVersion":"audit2-v1","featureSnapshotHash":"2b777f02fc9b… |
| malformed-missing | `POST /v1/predict/tiles` | {"boardId":"daily-activities","candidateTileIds":["eat","dri… | **422** | {"detail":[{"type":"missing","loc":["body","childId"],"msg":"Field required","input":{"boardId":"daily-activit… |

**Pseudonym reversal:** enumerating `childId` 1..100000 with the default key resolved every per-child key: {"cb:2bdf63f76e02a3d2:daily-activities":1,"c:2bdf63f76e02a3d2":1,"cb:52c77cc161e9d475:daily-activities":2,"c:52c77cc161e9d475":2}.
**Node and Python parity:** `hashChildIdForTelemetry(1)` = `2bdf63f76e02a3d2`, which matches the Python default: **true**.
**Note:** `/v1/predict/symbols` is unauthenticated but a passthrough. It echoes the candidates and uses no child data.

### 5-C aac-service (real `createApp`; token = 30 chars)

| Case | Request | Result |
|---|---|---|
| no-token | `GET /v1/tablet-events?childId=777` | **401** {"code":"unauthorized","message":"service token required","requestId":"62409998958bdfb5b9f… |
| wrong-token-same-length | `GET /v1/tablet-events?childId=777` | **401** {"code":"unauthorized","message":"service token required","requestId":"2a72d78cb52bee81da5… |
| wrong-token-short | `GET /v1/tablet-events?childId=777` | **401** {"code":"unauthorized","message":"service token required","requestId":"f64169a2cc2614bb392… |
| empty-token | `GET /v1/tablet-events?childId=777` | **401** {"code":"unauthorized","message":"service token required","requestId":"7a13fdff08d20d51d1b… |
| valid-token-ingest-child-777 | `POST /v1/tablet-events` | **400** {"code":"validation_error","message":"Idempotency-Key or client_event_id is required","req… |
| valid-token-read-arbitrary-child-777 | `GET /v1/tablet-events?childId=777` | **200** [] |
| valid-token-boards-x-child-id | `GET /v1/boards x-child-id:777` | **200** 8 |
| startup: no env (bare local run) | — | running on 127.0.0.1 (logs "accepts unauthenticated callers") |
| startup: compose defaults: LISTEN_HOST=0.0.0.0, no token | — | running on 0.0.0.0 (logs "accepts unauthenticated callers") |
| startup: NODE_ENV=production, no token | — | exited 1 — AAC_SERVICE_TOKEN is required in production. aac-service only trusts the monolith proxy. |
| startup: AUXEL_ENV=production, no token | — | exited 1 — AAC_SERVICE_TOKEN is required in production. aac-service only trusts the monolith proxy. |
| startup: NODE_ENV=staging, no token, 0.0.0.0 | — | running on 0.0.0.0 (logs "accepts unauthenticated callers") |
| startup: NODE_ENV=production + token + 0.0.0.0 | — | running on 0.0.0.0 |

(The POST returned 400 because the probe omitted the required `Idempotency-Key`. That's a probe-mechanics gap, not a control; the read path proves childId trust.)

### 5-D Test Inbox (real session middleware + child-mode gate; message seeded with a raw .eml blob)

| Env / caller | Request | Status | Fields | Subject | Raw MIME |
|---|---|---|---|---|---|
| production/anonymous | `GET /api/email/test-inbox` | **401** | message | — | — |
| production/anonymous | `GET /api/email/test-inbox/1` | **401** | message | — | — |
| production/anonymous | `GET /api/email/test-inbox/1?raw=1` | **401** | message | — | — |
| production/unrelated-caregiver | `GET /api/email/test-inbox` | **200** | connection, mailbox, messages, provider, providerConfigured, mailboxAddress, syncStatus, syncMessage | — | — |
| production/unrelated-caregiver | `GET /api/email/test-inbox/1` | **200** | message, attachments, parsedContent, rawMime | yes | **yes** |
| production/unrelated-caregiver | `GET /api/email/test-inbox/1?raw=1` | **200** | raw | — | **yes** |
| production/therapist | `GET /api/email/test-inbox` | **200** | connection, mailbox, messages, provider, providerConfigured, mailboxAddress, syncStatus, syncMessage | — | — |
| production/therapist | `GET /api/email/test-inbox/1` | **200** | message, attachments, parsedContent, rawMime | yes | **yes** |
| production/therapist | `GET /api/email/test-inbox/1?raw=1` | **200** | raw | — | **yes** |
| production/child-mode-session | `GET /api/email/test-inbox` | **403** | error | — | — |
| production/child-mode-session | `GET /api/email/test-inbox/1` | **403** | error | — | — |
| production/child-mode-session | `GET /api/email/test-inbox/1?raw=1` | **403** | error | — | — |
| development/anonymous | `GET /api/email/test-inbox` | **401** | message | — | — |
| development/anonymous | `GET /api/email/test-inbox/2` | **401** | message | — | — |
| development/anonymous | `GET /api/email/test-inbox/2?raw=1` | **401** | message | — | — |
| development/unrelated-caregiver | `GET /api/email/test-inbox` | **200** | connection, mailbox, messages, provider, providerConfigured, mailboxAddress, syncStatus, syncMessage | — | — |
| development/unrelated-caregiver | `GET /api/email/test-inbox/2` | **200** | message, attachments, parsedContent, rawMime | yes | **yes** |
| development/unrelated-caregiver | `GET /api/email/test-inbox/2?raw=1` | **200** | raw | — | **yes** |
| development/therapist | `GET /api/email/test-inbox` | **200** | connection, mailbox, messages, provider, providerConfigured, mailboxAddress, syncStatus, syncMessage | — | — |
| development/therapist | `GET /api/email/test-inbox/2` | **200** | message, attachments, parsedContent, rawMime | yes | **yes** |
| development/therapist | `GET /api/email/test-inbox/2?raw=1` | **200** | raw | — | **yes** |
| development/child-mode-session | `GET /api/email/test-inbox` | **403** | error | — | — |
| development/child-mode-session | `GET /api/email/test-inbox/2` | **403** | error | — | — |
| development/child-mode-session | `GET /api/email/test-inbox/2?raw=1` | **403** | error | — | — |

**Intended account:** N/A. The code has no per-account inbox; the inbox is global (`server/mail/service.ts:26,46` `visibilityScope: "global"`).

### 5-ASSESS assessment-service (real `createApp`, no headers)

| Case | Request | Status | Body |
|---|---|---|---|
| anon-submit-child-5 | `POST /v1/skill-assessments` | **201** | {"childId":5,"domainScores":{"communication":0.4},"supportLevel":3,"recommendedComplexity":1,"aiSumm… |
| anon-read-child-5 | `GET /v1/skill-assessments/latest?childId=5` | **200** | {"childId":5,"domainScores":{"communication":0.4},"supportLevel":3,"recommendedComplexity":1,"aiSumm… |
| anon-item-bank | `GET /v1/assessment/item-bank` | **200** |  |

### 5-E Migrations (fresh Postgres, CI sequence)
- Pass 1: 70 up-migrations, **0 errors**.
- Pass 2: **69 ok, 1 failed**:

| File | Error |
|---|---|
| `migrations/059_assessment_item_bank.sql` | psql:migrations/059_assessment_item_bank.sql:35: ERROR:  new row for relation "item_bank" violates check constraint "item_bank_rasch_pcm_params_check" |

- Schema drift from pass 1 to pass 2 (`pg_dump --schema-only`, ignoring the random `\restrict` tokens):
```
    > GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE assessment.assessment_responses TO <app role: local superuser>;
    > GRANT SELECT,USAGE ON SEQUENCE assessment.assessment_responses_id_seq TO <app role: local superuser>;
    > GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE assessment.shadow_scores TO <app role: local superuser>;
    > GRANT SELECT,USAGE ON SEQUENCE assessment.shadow_scores_id_seq TO <app role: local superuser>;
```
- Single-pass ACLs: `assessment_responses` = `{auxel_assessment=arwdDxtm}`; `shadow_scores` = `{auxel_assessment=arwdDxtm}`; `skill_assessments` includes `<app role>=arwd`. The app role is a superuser locally and in CI, so `has_table_privilege` = true regardless.
- Ledger tables: `data_migration_markers` (data one-shots only), `lap_star_ledger` and `playtime_world_activity_ledger` (product data). **No schema-version ledger.**
- `test:system` on the fresh database: **7 files, 18 tests passed**.

### 5-F Deployment and recovery inventory (repository only)

| Artifact | Found | Level | Notes |
|---|---|---|---|
| IaC / manifests (terraform, k8s, helm, fly, render, Procfile…) | NOT_FOUND | — | — |
| Deploy, release or registry-push workflow | NOT_FOUND | — | No workflow pushes an image |
| CI image builds | `aac-service-ci.yml:32` only (`docker build … -t auxel-aac:ci`) | E1 | Root, assessment, inference, voice and mlplatform images are not built in CI |
| Dockerfiles | 6 (root, aac, assessment, inference, voice, mlplatform) | E1 | inference install step fails (AUD-10, E2) |
| Health checks | `/health`, `/ready` (`server/index.ts:155,158`), `healthcheck.sh`, compose healthcheck, Caddy active `/ready` | E1 | Not executed in AUDIT-2 |
| Rollback mechanism | Runbooks only (`deploy/runbooks/behavior-deploy-rollback.md`, `docs/runbooks/*-rollback.md`); down migrations for 4 of 70 | E0 / E1 | No script, no drill record |
| Backup scripts | NOT_FOUND | — | — |
| Restore scripts | NOT_FOUND | — | `behavior-backup-restore.md` is a *post*-restore checklist ("After PITR or logical restore…"): no backup procedure, RPO/RTO or drill (E0) |
| Migration version tracking | **VERIFIED_ABSENT** | E2 | Catalog of a freshly migrated database |
| Production configuration | `server/security/transportPolicy.ts` (HTTPS `PUBLIC_APP_URL`, `ALLOW_PUBLIC_BIND`), `.env.example` | E1 | No production env or secrets inventory in the repo |
| Operational runbooks | 16 (`deploy/runbooks` 5, `docs/runbooks` 11) | E0 | — |

### 5-G External attack surface

| Route | Edge (Caddyfile / .host) | Upstream | Auth | Child auth | Service auth | Method | Evidence | Status |
|---|---|---|---|---|---|---|---|---|
| `/api/*` (monolith, 143 registrations, Appendix A) | catch-all → :3000 | monolith | session (`requireAuth`) except auth, health and static | `assertChildAccess`, `assertOwnsChild`, … (sweep) | n/a | all | E1 sweep + E2 tests | **external**, guarded (except AUD-02) |
| `/api/aac/*` | `handle` → :4002, path unchanged | aac-service | none added by the edge | none in aac (trusts childId) | token only if `production` | GET/POST | E2 | **external route, dead (404)**; bypasses the monolith |
| `/api/inference/*` | `handle` → :4003, path unchanged | inference | none | none | **none** | POST | E2 | **external route, dead (404)** |
| aac `/v1/boards`, `/v1/tablet-events` | not routable from the edge | aac :4002 (127.0.0.1 publish; 0.0.0.0 in container) | — | **none (trusts childId / x-child-id)** | optional (fails open) | GET/POST | E2/E3 | **internal**, unauthenticated by default |
| aac `/health`, `/ready` | — | aac | none | — | none | GET | E1 | internal |
| inference `/v1/predict/tiles`, `/v1/predict/symbols`, `/v1/cache/invalidate`, `/warmup`, `/metrics`, `/health`, `/ready` | not routable from the edge | inference :4003 (127.0.0.1 publish; uvicorn 0.0.0.0) | none | none | **none** | GET/POST | E3 | **internal**, unauthenticated, child data |
| assessment `/v1/skill-assessments`, `/latest`, `/v1/assessment/analyze`, `/v1/assessment/item-bank` | not in Caddy or compose | assessment :4003 default (127.0.0.1) | none | none | **none** | GET/POST | E2/E3 | **internal (loopback)**, unauthenticated, child data |
| `grafana.localhost` | `Caddyfile` only → grafana:3000 (`.host`: falls to the monolith) | Grafana | admin/admin (E1) | — | — | all | E2 routing | **external (on all interfaces, :443)** |
| voice-service :8080 | not in Caddy | voice | UNINSPECTED | UNINSPECTED | UNINSPECTED | — | compose publishes 127.0.0.1 | **unknown** |
| auth-service | not in Caddy or compose | auth-service | UNINSPECTED | — | — | — | — | **unknown** |
| Prometheus :9090, Alertmanager :9093, Loki :3100, Tempo :3200, OTel :4317/4318/8888/8889, Redis :6379 | not in Caddy | — | none (typical) | — | — | — | compose publishes on 127.0.0.1 | **internal (host loopback)** |

---

## 6. Unresolved questions

| # | Unknown | Why it matters | Evidence that would resolve it |
|---|---|---|---|
| 1 | Where and how production runs (host, edge config, env vars) | Every exposure verdict above is about the repo's configs, not production | Hosting manifest or production config inventory; an E3 run against staging |
| 2 | Is the production app DB role a superuser? | Decides whether AUD-12 breaks assessment submissions | `select rolsuper from pg_roles where rolname = current_user` in production |
| 3 | Is `MAILGUN_TEST_INBOX_RECIPIENT` set in any deployed environment? | Decides whether AUD-02 exposes real mail | Production env inventory |
| 4 | Are `TELEMETRY_HASH_SECRET` or `MLPLATFORM_HASH_SECRET` set anywhere? | Decides whether existing hashes are reversible (AUD-09) | Env inventory; compare a known hash |
| 5 | Is inference, assessment or aac deployed, and on what network? | Decides blast radius of AUD-05, AUD-08 and AUD-11 | Deployment topology |
| 6 | Does the inference image build in Docker, and is the inference CI job red? | AUD-10 confirmation in-container | `docker build` (Docker unavailable here); CI history (`gh` unauthenticated) |
| 7 | Grafana runtime behaviour with `admin/admin` | AUD-04 is E1 for the credentials | `docker compose up grafana` and a login attempt |
| 8 | voice-service and auth-service boundaries | Not inspected | Same method as §5-B/C |
| 9 | Backups: do any exist, what RPO/RTO? | G4 | Provider backup config plus a restore drill |
| 10 | Who owns on-call? | G10 | Named rotation |

---

## 7. Recommended remediation order

| Order | Item | Findings |
|---|---|---|
| P0-1 | Inference **and assessment** boundary: remove the `/api/inference/*` edge route (both Caddyfiles); mandatory service token on inference-service and assessment-service (mirror `aac-service/src/serviceAuth.ts`, fail closed at boot); clients send it; distinct assessment port | AUD-08, AUD-11 |
| P0-1b | Child pseudonym key: refuse the public default outside dev in both `child_hash.py` and `telemetryIds.ts` | AUD-09 |
| P0-2 | AAC edge: remove `/api/aac/*` from **both** Caddyfiles; CI check that the edge has no upstream on :4002 or :4003 | AUD-01 |
| P0-3 | Test Inbox: register the routes only in development; scope detail to the `test_inbox` mailbox; regression test (production + signed in → 404) | AUD-02 |
| P1-1 | Fail-closed services: a token is always required, except with an explicit dev flag plus a loopback bind; compose `:?` | AUD-05 (+08, 11) |
| P1-2 | Migrations: idempotent 059; 064 grants the app role; schema ledger + runner; double-pass snapshot equality; grant smoke as a non-superuser | AUD-03, AUD-12 |
| P1-2b | Inference image buildable; image built in CI | AUD-10 |
| P1-3 | Backup and restore drill script and CI job | G4 |
| P1-4 | Immutable SHA-tagged images; compose deploy/rollback drill (**G6 stays FAIL without a real target environment**) | G6 |
| P1-5 | Grafana credentials and loopback; webhook freshness and idempotent duplicate; repo hygiene | AUD-04, AUD-06, AUD-07 |

---

## 8. Final verdict

# NOT PRODUCTION READY

Gates preventing a READY verdict:
- **G1 FAIL:** unauthenticated child-data services (AUD-08, AUD-11, AUD-05) and cross-household mail read (AUD-02).
- **G3 FAIL:** environment separation not enforced (`staging` fails open), public default HMAC key, default Grafana credentials.
- **G6 FAIL:** no deploy artifact or pipeline, no rollback execution, inference image not buildable, no merge enforcement.
- **G8 FAIL:** pseudonymisation shown reversible; personal data in history.
- **G4 UNKNOWN:** no backup or restore evidence of any kind (a mandatory gate can't PASS without evidence).
- **G2, G5, G7, G9, G10 PARTIAL:** not PASS.

No finding is labelled BLOCKER. That label applies to individual findings; the gates above are what prevent shipping.

---

## H. Claim ledger (hallucination check)

| # | Claim (source) | Artifact | How checked | Result |
|---|---|---|---|---|
| 1 | inference-service has no auth on any route (plan) | `inference-service/main.py`, `cache.py`, `model_store.py` | grep for middleware, Depends, Header, token; executed anonymous calls | **VERIFIED** |
| 2 | aac-service is inference's only caller (plan) | repo-wide `git grep` | executed search | **VERIFIED** (Caddy routes it too; `assessment-service/openapi` reuses port 4003) |
| 3 | `inferenceClient.ts` sends no auth header (plan) | `aac-service/src/inferenceClient.ts:43-53` | full read | **VERIFIED** (only `Content-Type`) |
| 4 | Per-child tables at `baseline_model.py:34-38` (plan) | `mlplatform/training/baseline_model.py:34-38` | full read + fixture keys `c:`/`cb:` | **VERIFIED** |
| 5 | `hash_child_id` falls back to `auxel-dev-telemetry-hash` (plan) | `mlplatform/etl/child_hash.py:16` | read + executed | **VERIFIED** |
| 6 | Compose and inference Dockerfile set no hash secret (plan) | `docker-compose.yml`, `inference-service/Dockerfile`, `.env.example:93` | grep | **VERIFIED** (only commented in `.env.example`) |
| 7 | All inference routes expose child data (implied by plan) | `main.py:135-144` | read + executed | **REFINED:** `/v1/predict/symbols` is a passthrough with no child data |
| 8 | AUD-01: Caddy forwards `/api/aac/*` unchanged; aac 404 (AUDIT-1) | both Caddyfiles; real aac app | re-executed (markers, TLS, real-service chain) | **VERIFIED**; AUDIT-1 **missed `Caddyfile.host`** (coverage gap, now included) |
| 9 | AUD-02: anonymous 401, outsider 200 (AUDIT-1) | `registerMailRoutes.ts` | re-executed in production and development, 4 caller types | **VERIFIED** and extended |
| 10 | AUD-03: 059 fails at line 35 on re-apply (AUDIT-1) | `migrations/059…` | re-executed on fresh DB | **VERIFIED** |
| 11 | AUD-04: admin/admin, 80/443 all interfaces, grafana route (AUDIT-1) | `docker-compose.yml:135-136,220-221`; Caddyfile | grep + TLS marker probe | **VERIFIED** (routing now E2) |
| 12 | AUD-05: no token + no production marker → open /v1 (AUDIT-1) | `serviceAuth.ts`, `index.ts` | re-executed, 6-way startup matrix | **VERIFIED**; extended (`staging`) |
| 13 | AUD-06: "each replay inserts a new delivery event and can re-apply an old delivery status" (AUDIT-1) | `shared/schema.ts:608`; live `pg_indexes`; `server/storage/db/mail.ts` | schema + index + insert read | **DISPROVED** on Postgres (unique index; plain insert → 500; update not reached). Annotation rewritten and marked "corrected in AUDIT-2" |
| 14 | AUD-06: no timestamp window or token cache (AUDIT-1) | `server/mailgun.ts:117-138` | read | **VERIFIED** |
| 15 | AUD-07: 451 venv files; zip "390 files"; 0 secrets (AUDIT-1) | `git ls-files`; zip re-extracted | re-executed | **VERIFIED**, with a count correction: 253 regular files (390 = all `unzip -l` entries, directories included) |
| 16 | AUDIT-1: "157 route registrations swept" | sweep scripts | re-executed | **CLARIFIED:** 157 included test-harness files; 143 non-harness rows (Appendix A) |
| 17 | AUDIT-1: "only 4 down migrations of 70" | `migrations/` | pass 1 applied 70 up; 4 `_down` files | **VERIFIED** |
| 18 | AUDIT-1: "no migration ledger table" | fresh DB catalog | executed query | **VERIFIED** (now VERIFIED_ABSENT, E2) |
| 19 | AUDIT-1: "playtime-smoke.sh matched 'restore', probably unrelated" | `scripts/playtime-smoke.sh:13,103` | read | **VERIFIED unrelated** (UI theme-override restore) |
| 20 | Every `file:line` in `code-review.csv` exists | 18 references | mechanical check | **VERIFIED** (0 problems) |
| 21 | Probe APIs exist (`setChildModeLock`, `putObject`, `hashToken`, `createUser` role, `FeaturePipeline(hash_secret)`, submit schema) | `server/storage/types.ts:583-586`, `server/objectStore.ts:19-24`, `server/security/token.ts:13`, `shared/schema.ts:1171`, `mlplatform/etl/feature_pipeline.py:41,80`, `assessment-service/src/routes/assessments.ts:10-22` | read, then executed (probes ran) | **VERIFIED** |
| 22 | `docs/INTEGRATION.md:186`: Test Inbox is a "Dev dashboard" (E0) | doc vs server code | compared with `registerMailRoutes.ts` | **CONFLICTED:** doc says dev-only, server serves it in production; resolved in favour of executed behaviour (AUD-02) |
| 23 | `docs/audit/AAC_HTTP_PROBES.md`: edge `/api/aac/*` "would have been B" (E0, 2026-09-20) | doc | compared with E2 | **PARTIALLY CONFIRMED:** the route skips the monolith (VERIFIED), but with the real aac app it's 404, not B, because the path isn't stripped |

---

## Appendix A: monolith route surface (generated by `a2/surface.mjs` from `9af4902`)

"Auth" = presence of `requireAuth`/`requireCaregiver`/`requireTherapist`/`sessionUser`/a synthetics secret/a webhook signature in the handler body. "Child guard" = an ownership helper in the body. Handlers built by factories (e.g. crisis `transition()`) show NONE here even though they are guarded; see §2. Rows with NONE: 21 (auth, health, static, `/api` middleware, and the factory-built crisis routes).

| Method | Path | Auth | Child guard | Location |
|---|---|---|---|---|
| GET | `/{*path}` | NONE | - | server/static.ts:16 |
| GET | `/{*path}` | NONE | - | server/vite.ts:34 |
| USE | `/api` | NONE | - | server/routes.ts:41 |
| USE | `/api` | NONE | - | server/routes.ts:42 |
| GET | `/api` | NONE | - | server/routes.ts:69 |
| USE | `/api` | NONE | - | server/routes.ts:72 |
| USE | `/api/aac` | session/secret | yes | server/routes/registerAacProxyRoutes.ts:96 |
| POST | `/api/adaptive/event` | session/secret | yes | server/routes/registerAdaptiveRoutes.ts:132 |
| GET | `/api/adaptive/history` | session/secret | yes | server/routes/registerAdaptiveRoutes.ts:107 |
| GET | `/api/adaptive/state` | session/secret | yes | server/routes/registerAdaptiveRoutes.ts:85 |
| POST | `/api/assessment/analyze` | session/secret | yes | server/routes/registerAssessmentProxyRoutes.ts:88 |
| POST | `/api/assessment/analyze` | session/secret | yes | server/routes/registerAssessmentRoutes.ts:277 |
| GET | `/api/assessment/item-bank` | session/secret | - | server/routes/registerAssessmentProxyRoutes.ts:106 |
| GET | `/api/assessment/item-bank` | session/secret | - | server/routes/registerAssessmentRoutes.ts:360 |
| POST | `/api/auth/change-password` | session/secret | - | server/routes/registerAuthRoutes.ts:232 |
| POST | `/api/auth/forgot-password` | NONE | - | server/routes/registerAuthRoutes.ts:252 |
| POST | `/api/auth/login` | NONE | - | server/routes/registerAuthRoutes.ts:136 |
| POST | `/api/auth/logout` | NONE | - | server/routes/registerAuthRoutes.ts:179 |
| GET | `/api/auth/me` | session/secret | yes | server/routes/registerAuthRoutes.ts:187 |
| PATCH | `/api/auth/me` | session/secret | - | server/routes/registerAuthRoutes.ts:211 |
| POST | `/api/auth/reset-password` | NONE | - | server/routes/registerAuthRoutes.ts:399 |
| POST | `/api/auth/signup` | NONE | - | server/routes/registerAuthRoutes.ts:88 |
| POST | `/api/auth/verify-reset-otp` | NONE | - | server/routes/registerAuthRoutes.ts:361 |
| GET | `/api/behavior-events/patterns` | session/secret | yes | server/routes/registerBehaviorRoutes.ts:175 |
| GET | `/api/behavior/export` | session/secret | yes | server/routes/registerBehaviorRoutes.ts:204 |
| POST | `/api/behavior/interventions/complete` | session/secret | yes | server/routes/registerBehaviorRoutes.ts:445 |
| POST | `/api/behavior/learner-profile` | session/secret | yes | server/routes/registerAdaptiveRoutes.ts:230 |
| PUT | `/api/behavior/learner-profile` | session/secret | yes | server/routes/registerBehaviorRoutes.ts:316 |
| POST | `/api/care-plan/apply-recommendations` | session/secret | yes | server/routes/registerBehaviorRoutes.ts:348 |
| POST | `/api/care-plan/items` | session/secret | yes | server/routes/registerBehaviorRoutes.ts:649 |
| POST | `/api/child-mode/enter` | session/secret | yes | server/routes/registerChildModeRoutes.ts:22 |
| POST | `/api/child-mode/exit` | session/secret | - | server/routes/registerChildModeRoutes.ts:46 |
| GET | `/api/child-profile` | session/secret | yes | server/routes/registerBehaviorRoutes.ts:241 |
| GET | `/api/child-profile` | session/secret | yes | server/routes/registerBehaviorRoutes.ts:269 |
| GET | `/api/child-profile` | session/secret | yes | server/routes/registerBehaviorRoutes.ts:296 |
| GET | `/api/child-profile` | session/secret | yes | server/routes/registerBehaviorRoutes.ts:529 |
| GET | `/api/child-profile` | session/secret | yes | server/routes/registerChildProfileRoutes.ts:100 |
| PUT | `/api/child-profile` | session/secret | yes | server/routes/registerChildProfileRoutes.ts:113 |
| GET | `/api/child-profile` | session/secret | - | server/routes/registerParentalControlsRoutes.ts:25 |
| GET | `/api/child-profile` | session/secret | yes | server/routes/registerPlaytimeSettingsRoutes.ts:67 |
| PATCH | `/api/child-profile` | session/secret | yes | server/routes/registerPlaytimeSettingsRoutes.ts:87 |
| GET | `/api/child-profile` | session/secret | yes | server/routes/registerPlaytimeWorldStateRoutes.ts:88 |
| GET | `/api/child-profile` | session/secret | yes | server/routes/registerVoiceRoutes.ts:136 |
| GET | `/api/children` | session/secret | yes | server/routes/registerAuthRoutes.ts:418 |
| POST | `/api/children` | session/secret | - | server/routes/registerAuthRoutes.ts:424 |
| POST | `/api/communication/voice-enroll` | session/secret | yes | server/routes/registerVoiceRoutes.ts:200 |
| DELETE | `/api/communication/voice-sample` | session/secret | yes | server/routes/registerAdaptiveRoutes.ts:258 |
| POST | `/api/communication/voice-sample` | session/secret | yes | server/routes/registerVoiceRoutes.ts:85 |
| DELETE | `/api/communication/voice-sample` | session/secret | yes | server/routes/registerVoiceRoutes.ts:157 |
| POST | `/api/crisis/child-signal` | session/secret | yes | server/registerPhase4Routes.ts:597 |
| GET | `/api/crisis/events` | session/secret | yes | server/registerPhase4Routes.ts:693 |
| POST | `/api/crisis/events/:id/acknowledge` | NONE | - | server/registerPhase4Routes.ts:966 |
| POST | `/api/crisis/events/:id/escalate` | NONE | - | server/registerPhase4Routes.ts:967 |
| POST | `/api/crisis/events/:id/resolve` | NONE | - | server/registerPhase4Routes.ts:968 |
| POST | `/api/crisis/events/:id/viewed` | session/secret | yes | server/registerPhase4Routes.ts:970 |
| GET | `/api/crisis/health` | session/secret | yes | server/registerPhase4Routes.ts:723 |
| POST | `/api/crisis/sos` | session/secret | yes | server/registerPhase4Routes.ts:501 |
| GET | `/api/email/test-inbox` | session/secret | - | server/routes/registerMailRoutes.ts:98 |
| GET | `/api/email/test-inbox/:id` | session/secret | - | server/routes/registerMailRoutes.ts:119 |
| POST | `/api/instructional/candidates` | session/secret | yes | server/routes/registerInstructionalSafetyRoutes.ts:120 |
| GET | `/api/instructional/decisions` | session/secret | yes | server/routes/registerInstructionalSafetyRoutes.ts:23 |
| GET | `/api/instructional/review-queue` | session/secret | yes | server/routes/registerInstructionalSafetyRoutes.ts:39 |
| POST | `/api/instructional/review-queue` | session/secret | yes | server/routes/registerInstructionalSafetyRoutes.ts:155 |
| POST | `/api/instructional/review-queue/:id/decide` | session/secret | yes | server/routes/registerInstructionalSafetyRoutes.ts:53 |
| USE | `/api/learn-and-play` | NONE | - | server/routes/registerLearnAndPlayRoutes.ts:209 |
| GET | `/api/learn-and-play/config` | session/secret | - | server/routes/registerLearnAndPlayRoutes.ts:217 |
| POST | `/api/learn-and-play/functional-support-events` | session/secret | - | server/routes/registerLearnAndPlayRoutes.ts:298 |
| POST | `/api/learn-and-play/mismatch-override` | session/secret | yes | server/routes/registerLearnAndPlayRoutes.ts:416 |
| GET | `/api/learn-and-play/projection` | session/secret | yes | server/routes/registerLearnAndPlayRoutes.ts:263 |
| POST | `/api/learn-and-play/rum` | session/secret | - | server/routes/registerLearnAndPlayRoutes.ts:550 |
| GET | `/api/learn-and-play/stars` | session/secret | yes | server/routes/registerLearnAndPlayRoutes.ts:226 |
| GET | `/api/learn-and-play/telemetry` | session/secret | yes | server/routes/registerLearnAndPlayRoutes.ts:376 |
| PUT | `/api/learn-and-play/theme-preference` | session/secret | yes | server/routes/registerLearnAndPlayRoutes.ts:485 |
| GET | `/api/learn-and-play/theme-resolution` | session/secret | yes | server/routes/registerLearnAndPlayRoutes.ts:449 |
| POST | `/api/learn-and-play/trials` | session/secret | yes | server/routes/registerLearnAndPlayRoutes.ts:306 |
| POST | `/api/learn-and-play/world-state/visit` | session/secret | yes | server/routes/registerPlaytimeWorldStateRoutes.ts:110 |
| PATCH | `/api/parental-controls` | session/secret | - | server/routes/registerParentalControlsRoutes.ts:46 |
| PUT | `/api/parental-controls/pin` | session/secret | - | server/routes/registerParentalControlsRoutes.ts:31 |
| POST | `/api/parental-controls/pin/verify` | session/secret | - | server/routes/registerParentalControlsRoutes.ts:68 |
| POST | `/api/parental-controls/usage` | session/secret | yes | server/routes/registerParentalControlsRoutes.ts:105 |
| POST | `/api/parental-controls/usage/grant` | session/secret | yes | server/routes/registerParentalControlsRoutes.ts:147 |
| GET | `/api/parental-controls/usage/status` | session/secret | yes | server/routes/registerParentalControlsRoutes.ts:131 |
| USE | `/api/play-comm` | NONE | - | server/routes/registerPlayCommRoutes.ts:157 |
| GET | `/api/play-comm/aac/expansions` | session/secret | yes | server/routes/registerPlayCommRoutes.ts:268 |
| GET | `/api/play-comm/aac/shadow` | session/secret | yes | server/routes/registerPlayCommRoutes.ts:247 |
| POST | `/api/play-comm/events/functional-support` | session/secret | yes | server/routes/registerPlayCommRoutes.ts:338 |
| GET | `/api/play-comm/events/functional-support` | session/secret | yes | server/routes/registerPlayCommRoutes.ts:376 |
| POST | `/api/play-comm/events/partner-response` | session/secret | yes | server/routes/registerPlayCommRoutes.ts:404 |
| POST | `/api/play-comm/events/repair` | session/secret | yes | server/routes/registerPlayCommRoutes.ts:298 |
| DELETE | `/api/play-comm/messages/:id/draft` | session/secret | yes | server/routes/registerPlayCommRoutes.ts:227 |
| POST | `/api/play-comm/messages/:id/send` | session/secret | yes | server/routes/registerPlayCommRoutes.ts:193 |
| POST | `/api/play-comm/messages/draft` | session/secret | yes | server/routes/registerPlayCommRoutes.ts:165 |
| POST | `/api/play-comm/support-plans` | session/secret | yes | server/routes/registerPlayCommRoutes.ts:451 |
| GET | `/api/play-comm/support-plans/:childId` | session/secret | yes | server/routes/registerPlayCommRoutes.ts:435 |
| POST | `/api/playtime/session/activate` | session/secret | yes | server/routes/registerPlaytimeSessionRoutes.ts:209 |
| POST | `/api/playtime/session/end` | session/secret | yes | server/routes/registerPlaytimeSessionRoutes.ts:268 |
| POST | `/api/playtime/session/heartbeat` | session/secret | yes | server/routes/registerPlaytimeSessionRoutes.ts:239 |
| POST | `/api/playtime/session/start` | session/secret | yes | server/routes/registerPlaytimeSessionRoutes.ts:157 |
| GET | `/api/playtime/session/status` | session/secret | - | server/routes/registerChildModeRoutes.ts:86 |
| GET | `/api/playtime/session/status` | session/secret | yes | server/routes/registerPlaytimeSessionRoutes.ts:327 |
| GET | `/api/playtime/settings/child-view` | session/secret | yes | server/routes/registerPlaytimeSettingsRoutes.ts:33 |
| GET | `/api/session-logs` | session/secret | yes | server/routes/registerAdaptiveRoutes.ts:212 |
| GET | `/api/session-logs` | session/secret | yes | server/routes/registerBehaviorRoutes.ts:95 |
| POST | `/api/session-logs` | session/secret | yes | server/routes/registerBehaviorRoutes.ts:113 |
| GET | `/api/session-logs` | session/secret | yes | server/routes/registerBehaviorRoutes.ts:632 |
| GET | `/api/session-logs` | session/secret | yes | server/routes/registerSessionTabletRoutes.ts:86 |
| POST | `/api/session-logs` | session/secret | yes | server/routes/registerSessionTabletRoutes.ts:123 |
| GET | `/api/session-logs` | session/secret | yes | server/routes/registerSessionTabletRoutes.ts:191 |
| GET | `/api/session-logs` | session/secret | - | server/routes/registerSessionTabletRoutes.ts:213 |
| GET | `/api/session-logs` | session/secret | yes | server/routes/registerVoiceRoutes.ts:301 |
| GET | `/api/session-logs/daily-counts` | session/secret | yes | server/routes/registerSessionTabletRoutes.ts:104 |
| GET | `/api/skill-assessment` | session/secret | yes | server/routes/registerAssessmentProxyRoutes.ts:58 |
| POST | `/api/skill-assessment` | session/secret | yes | server/routes/registerAssessmentProxyRoutes.ts:73 |
| GET | `/api/skill-assessment` | session/secret | yes | server/routes/registerAssessmentRoutes.ts:86 |
| POST | `/api/skill-assessment` | session/secret | yes | server/routes/registerAssessmentRoutes.ts:107 |
| POST | `/api/tablet/events` | session/secret | yes | server/routes/registerSessionTabletRoutes.ts:151 |
| GET | `/api/therapist/children` | session/secret | - | server/registerPhase4Routes.ts:385 |
| GET | `/api/therapist/children/:childId/adherence` | session/secret | yes | server/registerPhase4Routes.ts:424 |
| GET | `/api/therapist/children/:childId/export` | session/secret | yes | server/registerPhase4Routes.ts:441 |
| GET | `/api/therapist/children/:childId/sessions` | session/secret | yes | server/registerPhase4Routes.ts:433 |
| GET | `/api/therapist/children/:childId/summary` | session/secret | yes | server/registerPhase4Routes.ts:403 |
| GET | `/api/therapist/children/:childId/trends` | session/secret | yes | server/registerPhase4Routes.ts:412 |
| POST | `/api/therapist/invites` | session/secret | yes | server/registerPhase4Routes.ts:219 |
| GET | `/api/therapist/invites` | session/secret | - | server/registerPhase4Routes.ts:265 |
| DELETE | `/api/therapist/invites/:inviteId` | session/secret | - | server/registerPhase4Routes.ts:273 |
| POST | `/api/therapist/invites/accept` | session/secret | - | server/registerPhase4Routes.ts:292 |
| POST | `/api/voice-analytics/event` | session/secret | yes | server/routes/registerVoiceRoutes.ts:270 |
| GET | `/api/voice-analytics/summary` | session/secret | yes | server/routes/registerVoiceRoutes.ts:321 |
| GET | `/api/voice/health` | session/secret | - | server/routes/registerAdaptiveRoutes.ts:174 |
| POST | `/api/voice/prepare-speakable` | session/secret | yes | server/routes/registerAdaptiveRoutes.ts:194 |
| POST | `/api/voice/speak` | session/secret | yes | server/routes/registerAdaptiveRoutes.ts:281 |
| POST | `/api/voice/speak/stream` | session/secret | yes | server/routes/registerAdaptiveRoutes.ts:322 |
| POST | `/api/voice/warmup` | session/secret | - | server/routes/registerAdaptiveRoutes.ts:184 |
| POST | `/api/webhooks/mailgun/events` | session/secret | - | server/routes/registerMailRoutes.ts:85 |
| GET | `/health` | NONE | - | server/index.ts:155 |
| GET | `/health` | NONE | - | server/routes.ts:33 |
| POST | `/internal/synthetics/lease` | session/secret | - | server/routes/registerSyntheticRoutes.ts:33 |
| GET | `/internal/synthetics/leases` | session/secret | - | server/routes/registerSyntheticRoutes.ts:61 |
| POST | `/internal/synthetics/provision` | session/secret | - | server/routes/registerSyntheticRoutes.ts:21 |
| POST | `/internal/synthetics/release` | session/secret | - | server/routes/registerSyntheticRoutes.ts:45 |
| POST | `/internal/synthetics/reset-new-caregivers` | session/secret | - | server/routes/registerSyntheticRoutes.ts:54 |
| GET | `/ready` | NONE | - | server/index.ts:158 |
| GET | `/ready` | NONE | - | server/routes.ts:36 |

## Appendix B: probe sources (re-run instructions)

Reproduced verbatim so §4 can be re-run without the deleted scratch files.

<details><summary>a2/inference_probe.py</summary>

\`\`\`python
"""AUDIT-2 probe B: inference-service boundary (read-only; scratch only).

Builds a two-child fixture model with the repo's own pipeline, then records what anonymous
callers receive. Prints one JSON line per case to stdout.
"""
from __future__ import annotations

import json
import os
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path

WT = Path(sys.argv[1]).resolve()
sys.path[:0] = [str(WT / "inference-service"), str(WT)]
for k in ("MLPLATFORM_HASH_SECRET", "TELEMETRY_HASH_SECRET", "SESSION_SECRET"):
    os.environ.pop(k, None)  # compose/Dockerfile set none of these (verified E1)

from mlplatform.etl.child_hash import hash_child_id  # noqa: E402
from mlplatform.etl.feature_pipeline import FeaturePipeline  # noqa: E402
from mlplatform.training.baseline_model import TileBaselineModel, build_tables, snapshot_hash  # noqa: E402

now = datetime(2026, 10, 3, tzinfo=timezone.utc)
taps = []
for child, tile in ((1, "eat"), (2, "drink")):
    taps += [{"child_id": child, "board_id": "daily-activities", "tile_id": tile, "occurred_at": now.isoformat()}] * 8
# Pipeline uses the service's own default key path (hash_secret=None -> env -> public default).
features = FeaturePipeline(hash_secret=None).materialize_from_taps(taps, as_of=now)
model = TileBaselineModel(build_tables(features), model_version="audit2-v1",
                          feature_snapshot_hash=snapshot_hash(features), min_support=1)
artifact = model.to_artifact()
tmp = Path(tempfile.mkdtemp()) / "model.json"
tmp.write_text(json.dumps(artifact))
os.environ["INFERENCE_MODEL_PATH"] = str(tmp)

from fastapi.testclient import TestClient  # noqa: E402
from main import app  # noqa: E402

c = TestClient(app)


def rec(case, method, path, **kw):
    r = c.request(method, path, **kw)
    try:
        body = r.json()
    except Exception:
        body = r.text[:120]
    print(json.dumps({"case": case, "req": f"{method} {path}", "sent": kw.get("json") or kw.get("params"),
                      "status": r.status_code, "body": body}))
    return r


tiles = lambda cid: {"childId": cid, "boardId": "daily-activities", "candidateTileIds": ["eat", "drink"]}

# Anonymous access to every route (no headers of any kind are sent).
rec("anon-health", "GET", "/health")
rec("anon-ready", "GET", "/ready")
rec("anon-metrics", "GET", "/metrics")
rec("anon-warmup", "POST", "/warmup")
# Cross-child: same anonymous caller, different childIds.
rec("anon-child1", "POST", "/v1/predict/tiles", json=tiles(1))
rec("anon-child2", "POST", "/v1/predict/tiles", json=tiles(2))
rec("anon-child-nodata", "POST", "/v1/predict/tiles", json=tiles(999))
rec("anon-symbols", "POST", "/v1/predict/symbols", json={"childId": 1, "candidateSymbolIds": ["a", "b"]})
# Cache eviction by anyone who can compute the hash.
rec("anon-cache-invalidate", "POST", "/v1/cache/invalidate", params={"child_id_hash": hash_child_id(1)})
# Malformed childId.
for label, cid in (("zero", 0), ("negative", -1), ("string", "abc"), ("huge", 2**63)):
    rec(f"malformed-{label}", "POST", "/v1/predict/tiles", json=tiles(cid))
body = tiles(1)
body.pop("childId")
rec("malformed-missing", "POST", "/v1/predict/tiles", json=body)

# Reversibility of the pseudonym: enumerate small ids with the public default key.
keys = [k for k in artifact["unigram"] if k.startswith(("c:", "cb:"))]
lookup = {hash_child_id(i): i for i in range(1, 100_001)}
resolved = {k: lookup.get(k.split(":")[1]) for k in keys}
print(json.dumps({"case": "hash-enumeration", "default_key_in_use": hash_child_id(1) == hash_child_id(1, "auxel-dev-telemetry-hash"),
                  "child_keys": keys, "resolved_child_ids": resolved}))

\`\`\`
</details>

<details><summary>a2/markers.mjs + a2/edge_probe.sh</summary>

\`\`\`js
// Marker upstreams: record method, path, and presence (never values) of auth-relevant headers.
import http from "node:http";
import { appendFileSync } from "node:fs";
const log = process.argv[2];
for (const [port, name] of [[18402, "AAC-SERVICE"], [18403, "INFERENCE"], [18300, "MONOLITH"], [18301, "GRAFANA"]])
  http.createServer((q, r) => {
    const h = q.headers;
    appendFileSync(log, JSON.stringify({ upstream: name, method: q.method, url: q.url,
      cookie: !!h.cookie, authorization: !!h.authorization, serviceToken: !!h["x-auxel-service-token"],
      xff: !!h["x-forwarded-for"] }) + "\n");
    r.writeHead(200, { "content-type": "text/plain" }); r.end(`${name} saw ${q.url}`);
  }).listen(port, "127.0.0.1");

\`\`\`

\`\`\`bash
#!/usr/bin/env bash
# AUDIT-2 probe A: run real caddy on each config; record status/redirect + upstream marker log.
set -u
cfg="$1"; scheme="$2"; port="$3"; out="$4"
caddy run --config "$cfg" --adapter caddyfile > "caddy-$(basename "$cfg").log" 2>&1 &
cpid=$!
sleep 3
probe() { # method path [host]
  local m="$1" p="$2" h="${3:-localhost}" line before after
  before=$(wc -l < upstream.jsonl 2>/dev/null || echo 0)
  line=$(curl -sk --path-as-is -m 5 -o /dev/null -X "$m" -H "Host: $h" -H 'Content-Type: application/json' \
    -w '%{http_code} %{redirect_url}' "$scheme://127.0.0.1:$port$p" -d '{}' 2>&1)
  sleep 0.2
  after=$(wc -l < upstream.jsonl 2>/dev/null || echo 0)
  local seen="(no upstream)"
  [ "$after" -gt "$before" ] && seen=$(tail -n $((after-before)) upstream.jsonl | tr '\n' ' ')
  printf '%s\t%s %s\tHost:%s\t%s\t%s\n' "$(basename "$cfg")" "$m" "$p" "$h" "$line" "$seen" >> "$out"
}
probe GET  '/api/aac/v1/boards?childId=1'
probe GET  '/api/aac/v1/tablet-events?childId=1'
probe POST '/api/inference/v1/predict/tiles'
probe POST '/api/inference/warmup'
probe POST '/api/inference/v1/cache/invalidate?child_id_hash=x'
probe POST '/warmup'
probe POST '/v1/predict/tiles'
probe POST '/v1/cache/invalidate?child_id_hash=x'
probe POST '/api/inference/../../v1/predict/tiles'
probe POST '/api/inference/..%2f..%2fv1/predict/tiles'
probe POST '/api/inference/%2e%2e/%2e%2e/v1/predict/tiles'
probe GET  '/api/children'
probe GET  '/' grafana.localhost
kill $cpid; wait $cpid 2>/dev/null

\`\`\`
</details>

<details><summary>audit-probes/audit2.probe.test.ts (run from a worktree at 9af4902)</summary>

\`\`\`ts
/** @vitest-environment node */
// AUDIT-2 probes C/D (+ assessment boundary, telemetry hash parity). Scratch worktree only.
// Results are written as JSON to AUDIT2_OUT; assertions only guard probe mechanics.
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { server as mswServer } from "../test/setup";
import { createApp as createAacApp } from "../aac-service/src/app";
import { createApp as createAssessmentApp } from "../assessment-service/src/app";
import { withRealSessionApp } from "../server/routes/childModeTestHarness";
import { registerMailRoutes } from "../server/routes/registerMailRoutes";
import { storage } from "../server/storage";
import { getObjectStore } from "../server/objectStore";
import { hashToken } from "../server/security/token";
import { hashChildIdForTelemetry } from "../server/observability/telemetryIds";

const results: Array<Record<string, unknown>> = [];
const rec = (section: string, kase: string, data: Record<string, unknown>) => results.push({ section, case: kase, ...data });

async function listen(app: { listen: (p: number, h: string, cb: () => void) => Server }): Promise<{ srv: Server; base: string }> {
  const srv = await new Promise<Server>((r) => {
    const s = app.listen(0, "127.0.0.1", () => r(s));
  });
  return { srv, base: `http://127.0.0.1:${(srv.address() as { port: number }).port}` };
}
async function call(base: string, method: string, path: string, headers: Record<string, string> = {}, body?: unknown) {
  const res = await fetch(base + path, {
    method,
    headers: { ...(body ? { "content-type": "application/json" } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json: unknown = text.slice(0, 160);
  try { json = JSON.parse(text); } catch { /* keep text */ }
  return { status: res.status, body: json };
}

describe("AUDIT-2 node probes", () => {
  beforeAll(() => {
    mswServer.close();
    for (const k of ["MAILGUN_API_KEY", "MAILGUN_DOMAIN", "MAILGUN_TEST_INBOX_RECIPIENT", "TELEMETRY_HASH_SECRET", "SESSION_SECRET"]) delete process.env[k];
  });
  afterAll(() => {
    writeFileSync(process.env.AUDIT2_OUT!, JSON.stringify(results, null, 1));
    mswServer.listen({ onUnhandledRequest: "error" });
  });

  it("C1: aac-service token checks", async () => {
    const TOKEN = "probe-service-token-0123456789";
    const { srv, base } = await listen(createAacApp({ serviceToken: TOKEN }));
    try {
      const ev = { childId: 777, events: [{ eventType: "tap", payload: { word: "probe" }, timestamp: new Date().toISOString() }] };
      for (const [kase, hdr] of [
        ["no-token", {}],
        ["wrong-token-same-length", { "x-auxel-service-token": "x".repeat(TOKEN.length) }],
        ["wrong-token-short", { "x-auxel-service-token": "short" }],
        ["empty-token", { "x-auxel-service-token": "" }],
      ] as const) {
        rec("C", kase, { req: "GET /v1/tablet-events?childId=777", ...(await call(base, "GET", "/v1/tablet-events?childId=777", hdr)) });
      }
      const ok = { "x-auxel-service-token": TOKEN };
      rec("C", "valid-token-ingest-child-777", { req: "POST /v1/tablet-events", ...(await call(base, "POST", "/v1/tablet-events", ok, ev)) });
      rec("C", "valid-token-read-arbitrary-child-777", { req: "GET /v1/tablet-events?childId=777", ...(await call(base, "GET", "/v1/tablet-events?childId=777", ok)) });
      const viaHeader = await call(base, "GET", "/v1/boards", { ...ok, "x-child-id": "777" });
      rec("C", "valid-token-boards-x-child-id", { req: "GET /v1/boards x-child-id:777", status: viaHeader.status, boards: Array.isArray((viaHeader.body as { boards?: unknown[] })?.boards) ? (viaHeader.body as { boards: unknown[] }).boards.length : viaHeader.body });
      expect(true).toBe(true);
    } finally {
      srv.close();
    }
  });

  it("C2: aac-service startup policy matrix", async () => {
    const combos: Array<[string, Record<string, string>]> = [
      ["no env (bare local run)", {}],
      ["compose defaults: LISTEN_HOST=0.0.0.0, no token", { LISTEN_HOST: "0.0.0.0" }],
      ["NODE_ENV=production, no token", { NODE_ENV: "production", LISTEN_HOST: "0.0.0.0" }],
      ["AUXEL_ENV=production, no token", { AUXEL_ENV: "production", LISTEN_HOST: "0.0.0.0" }],
      ["NODE_ENV=staging, no token, 0.0.0.0", { NODE_ENV: "staging", LISTEN_HOST: "0.0.0.0" }],
      ["NODE_ENV=production + token + 0.0.0.0", { NODE_ENV: "production", AAC_SERVICE_TOKEN: "t".repeat(24), LISTEN_HOST: "0.0.0.0" }],
    ];
    let port = 18510;
    for (const [kase, env] of combos) {
      port += 1;
      const base: NodeJS.ProcessEnv = { PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(port), ...env };
      const outcome = await new Promise<Record<string, unknown>>((resolve) => {
        const p = spawn("npx", ["tsx", "aac-service/src/index.ts"], { env: base, cwd: process.cwd() });
        let out = "";
        p.stdout.on("data", (d) => (out += d));
        p.stderr.on("data", (d) => (out += d));
        const t = setTimeout(() => {
          const m = out.match(/"host":"([^"]+)"/);
          p.kill("SIGTERM");
          resolve({ result: "running", boundHost: m?.[1] ?? "unknown", unauthNotice: /accepts unauthenticated/.test(out) });
        }, 6000);
        p.on("exit", (code) => {
          clearTimeout(t);
          resolve({ result: `exited ${code}`, message: (out.match(/AAC_SERVICE_TOKEN is required[^"]*/) ?? [""])[0] });
        });
      });
      rec("C", `startup: ${kase}`, outcome);
    }
    expect(results.some((r) => String(r.case).startsWith("startup"))).toBe(true);
  }, 60000);

  for (const env of ["production", "development"] as const) {
    it(`D: test inbox under NODE_ENV=${env}`, async () => {
      const prev = process.env.NODE_ENV;
      process.env.NODE_ENV = env;
      try {
        const conn = await storage.upsertMailProviderConnection({
          provider: "mailgun", displayName: "Mailgun test inbox", mailboxAddress: "inbox@example.test",
          inboundWebhookPath: "/api/webhooks/mailgun/events", status: "active", visibilityScope: "global",
          config: {}, lastError: null, lastSyncedAt: null,
        });
        const mbox = await storage.upsertMailbox({ connectionId: conn.id, role: "test_inbox", address: "inbox@example.test", displayName: "Mailgun test inbox", visibilityScope: "global", isActive: true });
        const rawKey = `audit2/raw-${env}-${Date.now()}.eml`;
        await getObjectStore().putObject({ key: rawKey, body: "Subject: PROBE reset code 424242\r\n\r\nPROBE-RAW-BODY" });
        const msg = await storage.upsertMailMessage({ connectionId: conn.id, mailboxId: mbox.id, recipient: "inbox@example.test", subject: "PROBE reset code 424242", bodyPlain: "PROBE-BODY", rawBlobKey: rawKey });
        const stamp = `${env}-${Date.now()}`;
        const caregiver = await storage.createUser({ email: `cg-${stamp}@example.test`, passwordHash: "x", name: "Unrelated Caregiver" });
        const therapist = await storage.createUser({ email: `th-${stamp}@example.test`, passwordHash: "x", name: "Therapist", role: "therapist" });
        const child = await storage.createChildProfile({ userId: caregiver.id, name: "Probe", avatar: "a.png", theme: "calm", complexityLevel: 1, interfaceType: "hybrid", sensoryPreferences: { sound: true, vibration: true, visualFeedback: true } });

        await withRealSessionApp(registerMailRoutes, async ({ request, loginAs }) => {
          const cg = await loginAs(caregiver);
          const th = await loginAs(therapist);
          const kid = await loginAs(caregiver);
          await storage.setChildModeLock(hashToken(kid.split("=")[1]), { userId: caregiver.id, childId: child.id });
          const cases: Array<[string, string | undefined]> = [["anonymous", undefined], ["unrelated-caregiver", cg], ["therapist", th], ["child-mode-session", kid]];
          for (const [who, cookie] of cases) {
            for (const path of ["/api/email/test-inbox", `/api/email/test-inbox/${msg.id}`, `/api/email/test-inbox/${msg.id}?raw=1`]) {
              const r = await request("GET", path, undefined, cookie);
              const m = (r.json as { message?: { subject?: string } }).message;
              rec("D", `${env}/${who}`, {
                req: `GET ${path}`, status: r.status,
                fields: Object.keys(r.json).slice(0, 8),
                subject: typeof m === "object" ? m?.subject : undefined,
                rawReturned: typeof (r.json as { raw?: string }).raw === "string" && (r.json as { raw: string }).raw.includes("PROBE"),
                rawMimePresent: typeof (r.json as { rawMime?: unknown }).rawMime === "string",
              });
            }
          }
        });
      } finally {
        process.env.NODE_ENV = prev;
      }
    });
  }

  it("ASSESS: assessment-service boundary", async () => {
    const { srv, base } = await listen(createAssessmentApp());
    try {
      rec("ASSESS", "anon-submit-child-5", { req: "POST /v1/skill-assessments", ...(await call(base, "POST", "/v1/skill-assessments", {}, { childId: 5, domainScores: { communication: 0.4 } })) });
      rec("ASSESS", "anon-read-child-5", { req: "GET /v1/skill-assessments/latest?childId=5", ...(await call(base, "GET", "/v1/skill-assessments/latest?childId=5")) });
      rec("ASSESS", "anon-item-bank", { req: "GET /v1/assessment/item-bank", status: (await call(base, "GET", "/v1/assessment/item-bank")).status });
    } finally {
      srv.close();
    }
  });

  it("HASH: telemetry hash parity with mlplatform default", () => {
    rec("HASH", "node-telemetry-child-1", { value: hashChildIdForTelemetry(1), matchesPythonDefault: hashChildIdForTelemetry(1) === "2bdf63f76e02a3d2" });
  });
});

\`\`\`
</details>

<details><summary>a2/surface.mjs</summary>

\`\`\`js
// Emit every monolith route registration with auth/child-guard evidence (read-only).
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
const root = process.argv[2];
const dirs = ["server/routes", "server"];
const ROUTE = /\b(app|router)\.(get|post|put|patch|delete|all|use)\(\s*(["'`][^"'`]+["'`]|[A-Za-z_][\w.]*)/g;
const shared = readFileSync(join(root, "shared/routes.ts"), "utf8");
const AUTH = /requireAuth\(|requireCaregiver\(|requireTherapist\(|requireSyntheticsSecret\(|verifyWebhookSignature\(|sessionUser/;
const CHILD = /assertOwnsChild|assertChildAccess|resolveRequestedChildId|assertPlayCommChildAccess|assertTherapistAccessToChild|resolveOwnedChildId|resolveChildId|loadChildAndBaseline|getChildProfilesByUserId/;
const rows = [];
for (const d of dirs) for (const f of readdirSync(join(root, d))) {
  if (!f.endsWith(".ts") || f.endsWith(".test.ts") || /TestHarness|SyntheticActor/.test(f)) continue;
  const src = readFileSync(join(root, d, f), "utf8");
  const starts = [...src.matchAll(ROUTE)].map((m) => ({ i: m.index, method: m[2].toUpperCase(), path: m[3] }));
  starts.forEach((s, k) => {
    const body = src.slice(s.i, k + 1 < starts.length ? starts[k + 1].i : src.length);
    let path = s.path.replace(/^["'`]|["'`]$/g, "");
    if (!/^["'`]/.test(s.path)) { // resolve api.x.y.path via shared/routes.ts when possible
      const leaf = s.path.split(".").slice(-2, -1)[0];
      const m = leaf && shared.match(new RegExp(`${leaf}:\\s*\\{[^}]*?path:\\s*["'\`]([^"'\`]+)`, "s"));
      path = m ? m[1] : `(${s.path})`;
    }
    if (s.method === "USE" && !path.startsWith("/api")) return;
    rows.push([s.method, path, AUTH.test(body) ? "session/secret" : "NONE", CHILD.test(body) ? "yes" : "-", `${d}/${f}:${src.slice(0, s.i).split("\n").length}`]);
  });
}
rows.sort((a, b) => a[1].localeCompare(b[1]));
for (const r of rows) console.log(r.join("\t"));

\`\`\`
</details>
