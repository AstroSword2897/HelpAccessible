# My World = Playtime (play-comm) — production audit findings

**Date:** 2026-08-27  
**Scope:** Phases A + B + C (compose, repair, support, Quiet Mode, Partner Mirror, review triage, Said What They Meant)  
**Live identity:** synthetics pool `SU-008` / `su-008@synthetic.auxel.test` / child `76` against `https://localhost` (Caddy → Node `:5001`)  
**Status vocabulary:** Pass / Fail / Blocked only. Claims require file, test, grep, git, or HTTP evidence.

**Post-audit update (Sep 2026):** Play-comm **write paths now persist to Postgres** (`048_play_comm.sql`) — composer send, functional-support events, and support plans. The Sev-1 “in-memory write path” gaps listed in [Remediation after audit](#remediation-after-audit) are **closed**. Remaining Fail items in this document (UI flag gating, context picker, triage, etc.) may still apply — re-run the audit checklist before a production gate.

**Related:** this document tracks the internal A/B/C delivery plan for the play-comm subsystem. For progress against the four-phase My World MVP plan, and for the named `AAC_ALWAYS_AVAILABLE` invariant, see [MY_WORLD_PHASE_STATUS.md](MY_WORLD_PHASE_STATUS.md). The two use different axes; do not read one's percentages as the other's.

## Verdict

**NOT PRODUCTION READY**

Locked safety rules in shared code and unit tests mostly hold. The product was not production-ready at audit time because the child write path did not persist into the play-comm tables Partner Mirror and send use. Two of those Sev-1 wiring gaps were fixed in the same session (see [Remediation after audit](#remediation-after-audit)). Remaining Fail items still block a production gate: no per-child flag, tablet chrome not fully gated, no child context picker, triage on the write path, unbounded list queries, banned-fields script not in GitHub Actions, LAP trials still in-memory.

---

## Remediation after audit

These were **Fail (Sev-1)** during the audit. They were then wired and re-proved live. They are **Pass** as of this document.

| Gap | Fix | Live proof |
| --- | --- | --- |
| Fast Support / Support grid POSTed to in-memory `POST /api/learn-and-play/functional-support-events`. Partner Mirror and triage read Postgres `GET /api/play-comm/events/functional-support`. | `postFunctionalSupportEvent.ts` POSTs `api.playComm.functionalSupportEvent.path`. LAP POST is **410 Gone**. | Synthetics: play-comm POST `201` appears in list. LAP POST is 410 and does **not** appear in the play-comm list. |
| Composer Send never called `/api/play-comm/messages/:id/send`. `usePlayCommChrome` acknowledged locally and returned `true`. | `sendPlayCommMessage.ts` drafts then sends. Chrome only clears after `"sent"`. 409 → `"needs_confirmation"`. | Empty segments send → **409** `SEND_REQUIRES_CHILD_CONFIRMATION`. Confirmed `"hello"` → **200** `status:sent`. |
| Transcript chip `onConfirm={() => undefined}` | Chip calls `speech.confirmForSend()`. | Code: `usePlayCommComposeSlots.tsx`. |

The LAP route returns **410 Gone**. Play-comm client code must use `/api/play-comm/events/functional-support`.

---

## Global invariants

Any Fail here fails the entire audit. Post-remediation statuses are listed.

| Invariant | Status | Evidence |
| --- | --- | --- |
| Zero intentional changes under `shared/behavior/**` | **Pass** | `git diff 2cc68e64 -- shared/behavior` empty. First play-comm commit `1256030` and later play-comm commits do not touch that tree. |
| Zero `createBehaviorEvent` from play-comm | **Pass** | Grep hits only `server/storage/**/behavior.ts`, `registerBehaviorRoutes.ts`, storage parity, and a **negative** test in `registerPlayCommRoutes.test.ts` (`never calls createBehaviorEvent or reads behavior_events`). Play-comm sources have no call sites. |
| Zero banned scoring fields in play-comm schemas / inserts / responses | **Pass** | Hits only allowlisted `bannedFields.ts` + tests. `bash scripts/ci-no-play-comm-banned-fields.sh` → `clean (allowlisted mentions only)`. |
| Context activation explicit only | **Fail** | `assertExplicitContextSelection` / `selectFunctionalSupportContext` exist (`selectContext.ts`) and are called on plan write (`registerPlayCommRoutes.ts` ~420) and `useFunctionalSupportPlan.selectContext`. **No UI calls `selectSupportContext`.** Grep of `client/` for `selectContext(` / `selectSupportContext` → only the hook definition. Support grid never opens from a child/partner picker. |
| Stop never forces support / never navigates to `/support` | **Pass** | `applyStopRequested()` sets `navigateTo: null`, `supportMode: false` (`stopWorkflow.ts`). Tests: `STOP_DOES_NOT_FORCE_WORKFLOW`, `ChildTablet.stopNeutral.test.tsx`, `ChildTablet.headerFastSupport.test.tsx`. |
| Quiet Mode never emits `SENSORY_OVERLOAD_DETECTED`; never removes compose/Talk | **Pass** | `quietMode.ts` / `useQuietModeController.ts` document no adaptive emit. `SENSORY_OVERLOAD_DETECTED` remains on Talk distress tiles in `ChildTablet.tsx` (~418–437), **not** on the Quiet Mode path. `mergeQuietModeWithAdaptive` hard-codes `talkAccess` / `composeAccess` / `moreWordsPathVisible` = `true`. Tests: `QUIET_MODE_EXACT_RESTORE`, `ALL_COMMUNICATION_REMAINS_AVAILABLE`. |
| Send 409 with zero child-confirmed segments | **Pass** | `registerPlayCommRoutes.ts` ~172–176. Test `SEND_REQUIRES_CHILD_CONFIRMATION`. Live synthetics 409 as above. Client `sendPlayCommMessage` returns `"needs_confirmation"` without posting when segments fail the check. |
| Help Me Say More never named corrections/fixes/improvements | **Pass** | Tray copy `"Help me say more"`; analytics prefix `help_me_say_more_`. Tests assert JSON/events do not match `/correction\|fixes\|improvements/`. |
| AAC shadow `maxSlots` hard-coded 6 | **Pass** | `AAC_SHADOW_MAX_SLOTS = 6` in `core40/ranking.ts`; API schema `z.literal(AAC_SHADOW_MAX_SLOTS)`; client `AacShadowRow` slices to 6; ranking test `hard-codes maxSlots at 6`. |
| Repair ribbon cannot be disabled | **Pass** | `REPAIR_RIBBON_DISABLED = false as const` (`repairActions.ts`). Ribbon `disabled={REPAIR_RIBBON_DISABLED}`. Test: `renders the fixed 10 actions and is never disabled`. |
| Entire surface gated behind `isLearnAndPlayEnabled()` | **Fail** | Server `/api/play-comm/*` 404 `FEATURE_DISABLED` when the **server** flag is off (`registerPlayCommRoutes.ts` ~123–130; test present). UI uses **`isLearnAndPlayUiEnabled()`**, a different function. `ChildTablet` always imports Neutral Stop, Fast Support dispatch, and header Break/Stop (~807–824, ~959) with **no** LAP UI flag. |

---

## Section 1 — Architectural integrity & modularity

### 1.1 Approved locations / leakage — **Fail**

Approved trees exist: `shared/learn-and-play/play-comm/**`, `client/src/components/learn-and-play/play-comm/**`, `client/src/lib/learn-and-play/play-comm/**`, `server/play-comm/**`, `server/storage/{db,memory}/playComm.ts`.

**Leakage (logic outside those trees):**

- `client/src/hooks/learn-and-play/usePlayCommChrome.ts`, `usePlayCommDraft.ts`, `usePlayCommSpeech.ts`, `useAacShadow.ts`, `useQuietModeController.ts`, `useLatestFunctionalSupportEvents.ts`, `useRecordPartnerResponse.ts`, `useFunctionalSupportPlan.ts`
- Mount wiring (expected): `ChildTablet.tsx`, `PlayModePanel.tsx`, `PlayLayout.tsx`, `CaregiverLearnPlay.tsx`
- HTTP adapter: `server/routes/registerPlayCommRoutes.ts`
- Contracts: `shared/schema.ts`, `shared/routes.ts`
- Review card: `client/src/components/instructional/ReviewQueueCard.tsx`

**Required fix:** Move play-comm hooks under `client/src/hooks/learn-and-play/play-comm/` (or `client/.../play-comm/`) so the approved-location rule is literal. Keep tablet/play/caregiver files as mount points only.

### 1.2 No `shared/behavior` imports / no `createBehaviorEvent` — **Pass**

Grep `from ['"].*shared/behavior` under play-comm paths: zero. See global invariant.

### 1.3 Flag off → API 404 and UI unmounted — **Fail**

API: Pass when `isLearnAndPlayEnabled()` is false (404 `FEATURE_DISABLED` on `/api/play-comm`).  
UI: Fail. Tablet play-comm Stop/Fast Support chrome is not unmounted. Dashboard LAP routes use `LearnAndPlayGate` + `isLearnAndPlayUiEnabled()`, which can diverge from the server flag.

**Required fix:** Gate `ChildTablet` Break/Stop, Neutral Stop, and play-comm imports on the same flag pairing used in production (`ENABLE_LEARN_AND_PLAY` + `VITE_ENABLE_LEARN_AND_PLAY`). Refuse mixed on/off.

### 1.4 Existing PlayLayout / galaxy / stars / routines unchanged — **Pass**

`git diff 2cc68e64 -- PlayGalaxyView.tsx StarJarWidget.tsx RoutineEditorPage.tsx RoutineRuntimePage.tsx` empty.  
`PlayLayout.tsx` and `CaregiverLearnPlay.tsx` gained additive overlays only (`+73 / -15` combined). Galaxy remains children of `PlayCommShell`. Star jar still in the PlayLayout header.

### 1.5 Spec surfaces are overlays, not a new `/child` or `/play/*` tree — **Pass**

`PlayHome` redirects to `/child?mode=games`. Compose / Quiet / Fast Support overlay `PlayModePanel` and `PlayLayout`. No Wouter `/compose` or `/support` route. Stop `open_support` opens an overlay (`data-testid="explicit-support-overlay"`), not `/support`.

### 1.6 Ranking / Quiet Mode / context / banned fields are shared pure functions — **Pass** (Quiet Mode client-only by spec)

- Ranking: `rankAacShadowSlots` in shared; `server/play-comm/shadowRank.ts` re-exports only. Client `useAacShadow` calls the same function. Golden test compares client/server.
- Quiet Mode apply/restore: shared `quietMode.ts`; client controller only (spec: client overlay).
- Context: shared `selectContext.ts`; server plan write + client hook.
- Banned fields: shared; server `rejectBanned` + storage `assertInsertPayload`.

### 1.7 DB and memory storage stay in sync — **Pass** with gap

`IStorage` play-comm methods are wired in both `DatabaseStorage.ts` and `MemoryStorage.ts` to `db/playComm.ts` / `memory/playComm.ts` (upsert draft, send, list/insert FS, repair, partner, plans).  
**Gap:** no `storageParity` coverage for play-comm. Method lists match by grep; behavior parity is unproven.

**Required fix:** Add play-comm rows to storage parity tests.

---

## Section 2 — Functional correctness

### 2.1 Communication pipeline — **Fail** (partial Pass after remediation)

| Sub-item | Status | Evidence |
| --- | --- | --- |
| Typed + Core 40 composition | **Pass** | `CommunicationComposer` + `Core40Drawer`; tests mount composer and 40/12 symbols. |
| Mic → TranscriptChip state machine | **Pass** (unit) | `speechSession.ts` idle/listening/unconfirmed/low-confidence. `TranscriptChip` states. **Blocked live:** browser SpeechRecognition not exercised in this audit. |
| Confidence &lt; 0.4 never auto-sends | **Pass** | `LOW_CONFIDENCE_THRESHOLD = 0.4`; `transcriptChipState` labels only; send is explicit button / API. |
| AAC shadow ≤ 6 deterministic | **Pass** | Shared rank + `maxSlots=6`; client and GET handler. |
| Help Me Say More ≤ 3, plan-first, two-tap for `system_suggestion` | **Pass** (unit) | `MAX_DEFAULT` 3; plan responses first and no expansion pad; `tapHelpMeSayMore` two-tap. Tray tests. |
| Draft persists via real IndexedDB | **Pass** (unit) | `auxel_play_comm_v1`, key `draft:{childId}:{sessionId}`, fake-indexeddb tests. Memory fallback if IDB missing. **Blocked live:** reload in browser not executed (browser MCP hung). |
| Draft clears only on successful send or discard | **Pass** | `usePlayCommDraft.clearAfterSuccessfulSend` / `discard`; composer waits for `onSend === true`. After remediation, chrome returns true only on `"sent"`. |
| Send 409 zero confirmed | **Pass** | Server + live synthetics + client pre-check. |

**Residual Fail:** Client send is now wired, but there is **no browser click-through** of Compose → Send on the tablet. Treat UI E2E as Blocked until a browser session completes.

### 2.2 Support & repair — **Fail**

| Sub-item | Status | Evidence |
| --- | --- | --- |
| FastSupportTray known vs new IDs | **Pass** (after remediation) | `dispatchFastSupport`: mapped ids → `onLearnerSupport`; new ids → play-comm POST. Tests assert URL `/api/play-comm/events/functional-support`. |
| Stop neutral only | **Pass** | See global invariant. |
| SupportGrid 4–10 cells | **Pass** (unit) | `SUPPORT_GRID_MIN_CELLS=4`, `MAX=10`. |
| Cell tap event + &lt;100ms checkmark, multi-tap | **Pass** (code) | Check animation `80ms` (`learn-and-play.css`). Multi-tap increments `checked`. After remediation, tap POSTs play-comm FS. |
| Repair ribbon 10 actions, never disabled | **Pass** | `REPAIR_ACTIONS` length 10, fixed order. Posts `/api/play-comm/events/repair`. |
| Context activation throws unless explicit | **Fail** | Server throws. **No picker UI.** `selectSupportContext` unused. Grid only renders if `activePlan` is set (`PlayModePanel.tsx`). |

**Required fix:** Explicit child/partner context picker that calls `selectFunctionalSupportContext` before opening the grid.

### 2.3 Quiet Mode — **Pass**

Exact delta + restore tests (`quietMode.test.ts`, `quietModePersist.test.ts`). `moreWordsPathVisible` forced true. No `SENSORY_OVERLOAD_DETECTED` on Quiet path. Merge uses max restrictiveness with adaptive mute winning. Compose/Talk remain.

### 2.4 Partner & review — **Pass** (after remediation) with residuals

- Partner Mirror uses `resolvePartnerMirrorCopy`; plan match → only `partnerResponse`; else idle `STATIC_PARTNER_PROMPTS`. Tests `PLAN_DRIVES_PARTNER_RESPONSE`.
- After remediation, child FS events land in the list Mirror polls (`useLatestFunctionalSupportEvents`, 4s).
- Triage: `PLAY_COMM_TRIAGE_THRESHOLD=5`, 7-day window, kind `functional_support_plan`. Test `enqueues review triage after five matching support writes`.
- Said What They Meant: localStorage only, `data-isolated="true"`, `assertSaidWhatTheyMeantIsolated`. Panel test does not change `computeGR`.
- Prompt blocklist: `ask them to say`, `eye contact`, `require`, `make them`, `prompt for speech` — static prompts tested clean.

**Residual:** Mirror still idle until an established plan matches. 4s poll not SSE. Said What They Meant is not server-persisted.

---

## Section 3 — Safety & policy enforcement

| Item | Status | Evidence |
| --- | --- | --- |
| 3.1 Banned-fields grep | **Pass** | Script clean. |
| 3.2 `createBehaviorEvent` in play-comm | **Pass** | Zero call sites; negative test. |
| 3.3 No `behavior_events` / pattern IDs to activate context | **Pass** | `selectContext.test.ts` source grep. |
| 3.4 `assertExplicitContextSelection` on every activation path | **Fail** | Called on plan write + hook. **Not** called from any visible activation UI (none exists). Fast Support / grid POST can omit `contextId`. |
| 3.5 `STOP_DOES_NOT_FORCE_WORKFLOW` | **Pass** | Test green in play-comm run (142 tests / 42 files). |
| 3.6 Quiet Mode invariants | **Pass** | Tests + code path. |
| 3.7 git vs main: zero `shared/behavior/**` | **Pass** | Diff vs merge-base `2cc68e64` empty. |

---

## Section 4 — Scalability & performance

| Item | Status | Evidence |
| --- | --- | --- |
| 4.1 Event tables append-only, no scoring on write | **Pass** | Inserts into `functional_support_events` / `repair_events` / `partner_response_events`. Banned-field assert on insert. No `createBehaviorEvent`. |
| 4.2 Draft debounce 250ms, scoped childId+sessionId | **Pass** | `PLAY_COMM_DRAFT_DEBOUNCE_MS = 250`, key `draft:{childId}:{sessionId}`. |
| 4.3 Shadow ranking O(n), n small, identical client/server | **Pass** | Catalog 40, slice 6; shared function. |
| 4.4 Support plan lookup indexed `(child_id, context)` | **Pass** | `idx_functional_support_plans_child_context` in `048_play_comm.sql` and `schema.ts`. |
| 4.5 Triage 7-day count indexed and **does not block write path** | **Fail** | Indexes: `idx_functional_support_events_child_occurred`, `idx_repair_events_child_occurred`. Count is list-then-filter in process. `await maybeEnqueuePlayCommTriage(...)` runs **before** `res.status(201)` (`registerPlayCommRoutes.ts` ~283–288, ~321–326). |
| 4.6 Multi-device / multi-child isolation | **Pass** | Drafts keyed by child+session; Quiet Mode / Said What They Meant `storageKeyForChild(childId, ...)`. Session id in `sessionStorage` per child. Same device, two children: isolated. Cross-device: no shared IDB (by design). |
| 4.7 Flag off removes surface with no residual cost | **Fail** | `ChildTablet` always bundles play-comm Stop/Fast Support. Vite still parses those imports. |
| 4.8 Bounded payloads; no unbounded / N+1 hot paths | **Fail** | `GET` list applies `limit` in JS **after** `listFunctionalSupportEvents(childId)` with **no SQL LIMIT** (`registerPlayCommRoutes.ts` ~345–349; `db/playComm.ts` ~170–181). Triage lists all events since 7 days. |

**Required fix:** SQL `LIMIT` on list; run triage after response (or outbox), not `await` on the request.

---

## Section 5 — Code quality & maintainability

| Item | Status | Evidence |
| --- | --- | --- |
| 5.1 Naming vs spec | **Pass** | Playtime / play-comm / Help me say more / Partner Mirror / Said What They Meant. Docs: My World = product language. |
| 5.2 Shared Zod as source of truth | **Pass** | `apiContracts.ts` + `shared/routes.ts` `api.playComm`. |
| 5.3 No duplicated ranking / Quiet / context | **Pass** | Server twins re-export shared. |
| 5.4 Focused components | **Pass** | Composer, tray, ribbon, grid, Mirror, SWTM panel split. Chrome hook is large (~250 lines) but single responsibility (shell). |
| 5.5 Explicit errors (409, SafetyPolicyViolation) | **Pass** | 409 codes; `SafetyPolicyViolation` on banned fields and context. |
| 5.6 Analytics / action IDs centralized | **Pass** | `HELP_ME_SAY_MORE_EVENTS`, `REPAIR_ACTIONS`, `DEFAULT_FAST_SUPPORT_TRAY`. |
| 5.7 Quiet Palette tokens once | **Pass** | `:root` / `.play-comm-shell` tokens in `learn-and-play.css`. |
| 5.8 Dead / dual-path scaffolding | **Pass** | `POST /api/learn-and-play/functional-support-events` is 410 GONE. Live write is `POST /api/play-comm/events/functional-support`. |

**Done:** LAP memory FS route returns 410; `ARCHITECTURE.md` / `ARCHITECTURE_NOTES.md` describe the play-comm Postgres write.

---

## Section 6 — Test coverage & CI

| Item | Status | Evidence |
| --- | --- | --- |
| 6.1 Phase A/B/C mandatory tests green | **Pass** (targeted) | `npx vitest run` on play-comm trees: **42 files, 142 passed**. Follow-up wiring tests: **10 files, 26 passed**. |
| 6.2 Banned-fields CI script clean | **Pass** locally / **Fail** as CI | Script exits 0. **Not referenced** in `.github/workflows/*` or `package.json`. |
| 6.3 LAP + behavior regression | **Pass** (sampled) | `learnAndPlayEnabled.test.ts`, `featureFlag.test.ts`, `pipeline.test.ts`, `pipeline.golden.test.ts`, `registerLearnAndPlayRoutes.test.ts`: **5 files, 27 passed**. Full `npm test` (~3552) **not re-run** this session. Prior session: 1 unrelated fail `server/pronunciation/pronunciation.test.ts` FK `childId: 1`. |
| 6.4 Coverage of pure functions / handlers / UI safety | **Pass** | Ranking, Quiet, Stop, 409, banned fields, triage, Mirror, ribbon, grid, composer IDB. |
| 6.5 Negative tests for major safety invariants | **Pass** | 409, banned fields, explicit context throw, Stop not `/support`, no behavior_events in play-comm source, Help Me Say More naming. |

**Required fix:** Wire `scripts/ci-no-play-comm-banned-fields.sh` into the existing CI workflow (do not invent a separate product job family if policy forbids new workflows — add a step to `check-and-test` or `instructional-safety`). Re-run full `npm test` before merge. Investigate pronunciation FK fail if it reproduces.

---

## Section 7 — Observability & operability

| Item | Status | Evidence |
| --- | --- | --- |
| 7.1 Key events queryable | **Pass** | Durable rows in `communication_messages`, `functional_support_events`, `repair_events`, `partner_response_events`, `instructional_review_queue`. HTTP access logs `event_type: http_request` + `status_code` (`server/index.ts`). |
| 7.2 Analytics naming | **Pass** | `help_me_say_more_*`. `trackLapEvent` remains a DEV console shim (`LEARN_AND_PLAY_PR8_KNOWN_LIMITATIONS.md` #6). |
| 7.3 Feature flag visible | **Fail** | No boot diagnostic line dedicated to play-comm. LAP enablement is env-only. Mixed server/UI flags are silent. |
| 7.4 Failed sends, 409s, SafetyPolicyViolations observable | **Pass** (HTTP) / **Fail** (structured) | 409/400 JSON returned; request log records status. Handlers `catch { 500 }` swallow triage/insert errors with no `code` / no metric. |
| 7.5 No unexpected PII beyond existing patterns | **Pass** | Synthetics emails `@synthetic.auxel.test`. Segments can contain child speech text (same class as existing tablet logs). Banned scoring fields absent. |

---

## Section 8 — Documentation & handover

| Item | Status | Evidence |
| --- | --- | --- |
| 8.1 My World = Playtime / Learn & Play product language | **Pass** | `README.md` table; `docs/LEARN_AND_PLAY_PRIVACY.md`; this file. |
| 8.2 Limitations (LAP trial persistence) documented | **Pass** | `docs/LEARN_AND_PLAY_PR8_KNOWN_LIMITATIONS.md` item 1. Play-comm tables (`048`) called out as separate. |
| 8.3 Safety boundaries in code / ADRs | **Pass** (code comments) / **Fail** (stale architecture) | Strong comments on Stop, Quiet Mode, banned fields, explicit context. `ARCHITECTURE.md` / `ARCHITECTURE_NOTES.md` still say Fast Support POSTs in-memory LAP events. |
| 8.4 Runbook for flags and failure modes | **Fail** | README lists `ENABLE_LEARN_AND_PLAY` / `VITE_ENABLE_LEARN_AND_PLAY`. No play-comm runbook for 409, `FEATURE_DISABLED`, Caddy `:443` vs Node `:5001`, Secure cookies vs `http://127.0.0.1:5001`. |

**Required fix:** Short runbook section (flags, 401 Secure-cookie mismatch, 409 send, dual-flag trap). Update architecture docs to play-comm Postgres.

---

## Section 9 — Production readiness gate

| Question | Answer |
| --- | --- |
| Is every section Pass? | **No.** |
| Full child + caregiver E2E happy path? | **API yes (synthetics).** Tablet click-through **Blocked** (browser MCP did not complete). Partner Mirror can show play-comm events after remediation; established-plan copy still needs a reviewed plan. |
| Full safety path (Stop, Quiet Mode, explicit context, banned fields) tested? | Stop / Quiet / banned fields **Pass**. Explicit context **Fail** (no UI). |
| CI fully green? | **Blocked.** Targeted suites green. Banned-fields script not in GHA. Full `npm test` not re-run here. |
| Enable for a subset of children with zero impact on others? | **Fail.** Flags are process-wide, not per `childId`. |
| Open Sev-1 / Sev-2? | **Yes.** See below. |

---

## Consolidated Fail and Blocked (by severity)

### Sev-1 — must fix before production

1. **No per-child enablement.** `ENABLE_LEARN_AND_PLAY` / `VITE_ENABLE_LEARN_AND_PLAY` are global. Cannot enable “for a subset of children with zero impact on others.”
2. **Tablet chrome not gated.** Header Break/Stop and Neutral Stop always load on `/child`. Violates “entire surface behind `isLearnAndPlayEnabled()`.”
3. **No explicit context picker.** Support grid / plan-driven Partner Mirror copy cannot activate from the child UI. `selectSupportContext` is dead.

### Sev-2 — must fix before calling the layer production-grade

4. **Triage `await` on the write path** plus unbounded `listFunctionalSupportEvents` (limit applied in memory).
5. **Banned-fields script not in GitHub Actions.**
6. **Dual FS route is 410** (`/api/learn-and-play/functional-support-events`). Live write is play-comm Postgres.
7. **Stale architecture docs** still describe the in-memory Fast Support write.
8. **Play-comm hook leakage** outside approved directories (maintainability / review surface).
9. **LAP trial persistence still memory** (documented; still a production blocker for Learn & Play as a whole).
10. **No structured log/metric** for 409 / `SafetyPolicyViolation` beyond generic HTTP logs.

### Blocked — not fully verified this session

11. **Browser click-through** of `/child?mode=games` compose/send and `/dashboard/learn-and-play` Mirror (MCP navigate hung previously). API path proved with synthetics cookies.
12. **Full `npm test`** and pronunciation FK failure (`childId: 1` vs min id 22) not re-run after the wiring change.
13. **Mic / IndexedDB reload** on a real browser profile (unit + fake-indexeddb only).
14. **Storage parity** for play-comm db vs memory: methods exist; no dedicated parity test.

---

## Live synthetics log (2026-08-27)

Account: `SU-008`, user id `77`, child id `76`, origin `https://localhost`.

| Step | Result |
| --- | --- |
| `POST /internal/synthetics/provision` | `200` `{upserted:12}` |
| `POST /internal/synthetics/lease` persona `returning` | `200` `su-008@synthetic.auxel.test` |
| `POST /api/auth/login` + `X-Synthetic-Secret` | `200` |
| `GET /api/auth/me` | `200` `defaultChildId: 76` |
| `POST /api/play-comm/events/functional-support` `quiet` | `201` `id:2` |
| `GET /api/play-comm/events/functional-support?childId=76` | `200` includes `quiet` |
| `POST /api/learn-and-play/functional-support-events` `should-not-mirror` | `410`; **not** in play-comm list |
| `POST /api/play-comm/messages/:id/send` empty segments | `409` `SEND_REQUIRES_CHILD_CONFIRMATION` |
| `POST .../send` confirmed typed `hello` | `200` `status:sent` |

**Local trap (ops):** `PUBLIC_APP_URL=https://localhost` + `COOKIE_SECURE=1` means `http://127.0.0.1:5001` APIs stay 401. Caddy must proxy `:443` → Node `:5001`. Host Caddyfile originally proxied `:3000` (502 until reload).

---

## What production enablement still requires

1. Per-child (or cohort) flag, default off.
2. Gate all tablet play-comm chrome on that flag (and keep server 404 when off).
3. Ship an explicit context picker; do not infer context.
4. Move triage off the request; SQL-limit list endpoints.
5. Add banned-fields script to CI; full suite green.
6. Remove or 410 the in-memory LAP FS route; fix architecture docs.
7. Real browser E2E on synthetics (Playtime compose/send + caregiver Mirror).
8. LAP trial Postgres persistence (pre-existing, documented).

Until those land, keep Learn & Play **off** in production (`ENABLE_LEARN_AND_PLAY` unset / not `1`, `VITE_ENABLE_LEARN_AND_PLAY` not `true`).

---

## Enhancement plan completion (Phases A / B / C)

**Summary:** ~**85% implemented** against the technical plan (module layout, APIs, tests, overlays). **~84% of phase gate checkpoints Pass** (16 Pass, 2 Partial, 1 Fail of 19). **Production gate: Fail** — three Sev-1 items (per-child flag, tablet chrome gating, explicit context picker) block “done,” independent of raw implementation %.

Interactive view: [play-comm production audit canvas](/Users/nani/.cursor/projects/Users-nani-HelpAccessible/canvases/play-comm-production-audit.canvas.tsx).

### Phase completion at a glance

| Phase | Est. eng-days | Gate checkpoints | Pass | Partial | Fail | Est. % done |
| --- | --- | --- | --- | --- | --- | --- |
| **A** — Foundation + shell | ~10 | 6 | 6 | 0 | 0 | **~92%** |
| **B** — Data + communication flows | ~16 | 7 | 6 | 0 | 1 | **~86%** |
| **C** — Partner + polish | ~12 | 6 | 4 | 2 | 0 | **~80%** |
| **Weighted total** | ~38 | 19 | 16 | 2 | 1 | **~85%** |

**Before Phase B:** Phase A gate items all **Pass** (shell, Quiet Mode, Fast Support/Stop, drafts, safety gates, Quiet Palette).

**Before Phase C:** Phase B gate **blocked** on checkpoint 5 (Support Grid + Plans — no explicit context picker UI).

**“Feature done” (Phase C gate):** **Not met** — CI banned-fields not in GHA, full `npm test` not re-run (Partial); docs stale on architecture (Partial).

### End of Phase A checkpoints

| # | Checkpoint | Status | Evidence |
| --- | --- | --- | --- |
| 1 | Shell is additive — PlayCommShell wraps PlayLayout; galaxy/domains/stars/routines untouched | **Pass** | `PlayModePanel.tsx` nests `PlayGalaxyView` inside `PlayCommShell`; `git diff 2cc68e64` empty on galaxy/star/routine files |
| 2 | Quiet Mode — exact restore, `moreWordsPathVisible` always true, no `SENSORY_OVERLOAD_DETECTED`, max restrictiveness with adaptive, Talk/compose never removed | **Pass** | `quietMode.test.ts` `QUIET_MODE_EXACT_RESTORE`; `mergeQuietModeWithAdaptive.test.ts` `ALL_COMMUNICATION_REMAINS_AVAILABLE`; no adaptive emit in `useQuietModeController.ts` |
| 3 | Fast Support + Stop — tray replaces Break/Stop strip; known actions → `onLearnerSupport`; new ids → `functional_support_events` only; Stop neutral only, never auto support | **Pass** | `PlayModePanel.test.tsx` LAP on shows `FastSupportTray`; `dispatchFastSupport` → play-comm POST; `stopWorkflow.test.ts` `STOP_DOES_NOT_FORCE_WORKFLOW`; `ChildTablet.stopNeutral.test.tsx` |
| 4 | Draft system — IndexedDB persist, clear on send/discard only, `ContinueDraftChip` when draft exists | **Pass** | `draftStore.test.ts` key `draft:{childId}:{sessionId}`; `CommunicationComposer.test.tsx`; `sendPlayCommMessage` clears only on `"sent"` |
| 5 | Safety gates — `bannedFields.ts`, `assertExplicitContextSelection`, zero `shared/behavior/**` edits | **Pass** | `bannedFields.ts` + CI script; `selectContext.test.ts` `CONTEXT_IS_EXPLICIT`; git diff empty on `shared/behavior` |
| 6 | Visual baseline — Quiet Palette, touch ≥64px (72px Fast Support), child text 20px | **Pass** | `learn-and-play.css` tokens `--touch-min: 64px`, `--touch-support: 72px`, `--child-font-size: 20px` |

**Phase A residuals (not gate blockers):** `ChildTablet` header Break/Stop still mounted (delegates to same Fast Support path; not gated on LAP flag — see Sev-1). Plan file `quietModeStore.ts` implemented as `quietModePersist.ts`.

### End of Phase B checkpoints

| # | Checkpoint | Status | Evidence |
| --- | --- | --- | --- |
| 1 | Data layer — migration 048, no banned scoring fields, no FK to ABC/scoring | **Pass** | `migrations/048_play_comm.sql`; `assertInsertPayload` + `SUPPORT_ACTION_NOT_BEHAVIOR_SCORE` tests |
| 2 | APIs gated — 404 when LAP off; auth `requireAuth` + `assertOwnsChild`; send 409 | **Pass** | `registerPlayCommRoutes.test.ts` `FEATURE_DISABLED`; `SEND_REQUIRES_CHILD_CONFIRMATION`; synthetics 409/200 |
| 3 | AAC shadow — shared pure rank, server import identity, golden test, `maxSlots=6`, no ML | **Pass** | `core40/ranking.golden.test.ts`; `shadowRank.ts` re-export; `AAC_SHADOW_MAX_SLOTS = 6` |
| 4 | Help Me Say More — `HelpMeSayMoreTray`, ≤3 chips, plan-first, two-tap `system_suggestion` | **Pass** | `HelpMeSayMoreTray.test.tsx`; `helpMeSayMore.ts` plan-first; `tapHelpMeSayMore` two-tap |
| 5 | Support Grid + Plans — plan-driven 4–10 cells; explicit context only; functional response no expansion | **Fail** | `SupportGridTakeover` + tests Pass; **`selectSupportContext` never called from UI**; grid only when `activePlan` set without picker |
| 6 | Repair ribbon — 10 fixed actions, never disabled | **Pass** | `repairActions.ts` length 10; `RepairRibbon.test.tsx` |
| 7 | Boundary audit — no `createBehaviorEvent`; no `behavior_events` / pattern IDs for plan activation | **Pass** | Grep + `registerPlayCommRoutes.test.ts` negative test |

**Phase B residuals:** `?blend=1` compose blend not implemented; server draft endpoints exist, client uses them on send (not full multi-device draft sync). Browser compose→send click-through **Blocked**.

### End of Phase C checkpoints

| # | Checkpoint | Status | Evidence |
| --- | --- | --- | --- |
| 1 | Partner Mirror — latest FS events; plan `partnerResponse` only; prompt blocklist | **Pass** | `PartnerMirror.test.tsx` `PLAN_DRIVES_PARTNER_RESPONSE`; `partnerPrompts.test.ts` blocklist |
| 2 | Review triage — ≥5 / 7d → `functional_support_plan` queue item; observable copy only | **Pass** (Sev-2) | `reviewTriage.test.ts`; kind in `instructionalDecisions.ts`. **Residual:** `await` triage on write path (Sev-2) |
| 3 | Said What They Meant — isolated panel, not blended into GR/SDI/LPI | **Pass** | `SaidWhatTheyMeantPanel.test.tsx`; `assertSaidWhatTheyMeantIsolated` |
| 4 | Full communication availability under Quiet Mode and support context | **Pass** | `PlayCommShell.test.tsx` + `mergeQuietModeWithAdaptive.test.ts` |
| 5 | Final safety & regression — CI banned-fields, LAP + behavior green, flag gates surface | **Partial** | Targeted vitest green (142 + 26 wiring). **Fail:** script not in GHA; full `npm test` **Blocked** |
| 6 | Documentation — My World = Playtime; LAP trial persistence note | **Partial** | `README.md`, `LEARN_AND_PLAY_PRIVACY.md`, PR8 limitations **Pass**. `ARCHITECTURE.md` still describes in-memory Fast Support write **Fail** |

### Route / surface mapping (logical → concrete)

| Spec surface | Status | Notes |
| --- | --- | --- |
| Calm Home (`/child?mode=games` + galaxy) | **Pass** | `PlayModePanel` + `PlayGalaxyView` |
| `/compose` (drawer overlay) | **Pass** | `composeOpen` state + `CommunicationComposer`; no Wouter route |
| `/compose/blend` | **Not done** | No `?blend=1` handling found |
| `/support` (grid takeover) | **Partial** | `SupportGridTakeover` exists; opens only when `activePlan` set — no explicit picker |
| `/support/context/:contextId` | **Partial** | Plan lookup by context on server; child UI cannot set context explicitly |
| `/settings/accessibility` | **Not done** | No dedicated route/sheet; Quiet Mode toggle only |
| `/settings/quiet` | **Partial** | `QuietModeToggle` + `useQuietModeController`; no separate config sheet |
| `/partner` | **Pass** | `CaregiverLearnPlay.tsx` Partner Mirror + SWTM |
| `/partner/review-queue` | **Pass** | `ReviewQueueCard` on Overview + `registerInstructionalSafetyRoutes` |
| `/dashboard/learn-and-play/context-plans` | **Not done** | No Wouter route in `App.tsx` |

### Module layout vs plan

| Area | Status |
| --- | --- |
| `shared/learn-and-play/play-comm/**` (types, schemas, core40, quietMode, functionalSupport, events, bannedFields) | **Pass** — all planned files present (`schemas.ts`, `events.ts`, `apiContracts.ts`) |
| `client/.../play-comm/**` components | **Pass** — all listed components except plan name `QuietModeController` → `QuietModeToggle` + `useQuietModeController` |
| `client/src/lib/.../play-comm/` | **Pass** — `draftStore.ts`, `quietModePersist.ts` (plan: `quietModeStore.ts`), `sessionId.ts`, `sendPlayCommMessage.ts` (post-audit) |
| `client/src/hooks/learn-and-play/` play-comm hooks | **Partial** — logic exists but **outside** approved `…/play-comm/` subtree (Sev-2 leakage) |
| `server/routes/registerPlayCommRoutes.ts` | **Pass** |
| `server/play-comm/` + `server/storage/**/playComm.ts` | **Pass** |
| `migrations/048_play_comm.sql` | **Pass** |
| Touch points (`PlayLayout`, `PlayModePanel`, `ChildTablet`, `CaregiverLearnPlay`, `routes.ts`, CSS) | **Pass** (additive) |
| `shared/behavior/**` | **Pass** — zero intentional edits |

### Mandatory test IDs (plan)

| Test id | Status |
| --- | --- |
| `FUNCTIONAL_RESPONSE_REQUIRES_NO_EXPANSION` | **Pass** |
| `CONTEXT_IS_EXPLICIT` | **Pass** (unit); **Fail** (no activation UI) |
| `PLAN_DRIVES_PARTNER_RESPONSE` | **Pass** |
| `SUPPORT_ACTION_NOT_BEHAVIOR_SCORE` | **Pass** |
| `ALL_COMMUNICATION_REMAINS_AVAILABLE` | **Pass** |
| `STOP_DOES_NOT_FORCE_WORKFLOW` | **Pass** |
| `SEND_REQUIRES_CHILD_CONFIRMATION` | **Pass** |
| `QUIET_MODE_EXACT_RESTORE` | **Pass** |
| Shadow ranking golden (client/server identity) | **Pass** |
| CI `ci-no-play-comm-banned-fields.sh` | **Pass** locally / **Fail** in GHA |

### Red flag list (any phase)

| Red flag | Status |
| --- | --- |
| New scoring / engagement / emotion / compliance fields | **Clear** |
| Auto-selection of support context | **Present** — no picker; plan cannot activate from child UI |
| Stop forcing support workflow | **Clear** |
| Quiet Mode removing compose or emitting sensory-overload | **Clear** |
| Edits inside `shared/behavior/**` | **Clear** |
| Help Me Say More named corrections/fixes/improvements | **Clear** |
| Communication conditionally unavailable | **Clear** |

### What remains to reach 100% plan + production gate

1. **Sev-1:** per-child flag, gate `ChildTablet` play-comm chrome, explicit context picker → Support grid.
2. **Phase B gap:** context dock UI (`Who/Where/Doing/Object/Need` + “Use support plan: …”).
3. **Phase C / surfaces:** `/dashboard/learn-and-play/context-plans`, accessibility/quiet settings sheets, optional `?blend=1`.
4. **Sev-2:** triage off request path, SQL LIMIT lists, CI banned-fields step, 410 LAP memory FS route, hook path cleanup, architecture doc refresh.
5. **Verification:** full `npm test`, browser E2E on synthetics, storage parity tests for play-comm.
