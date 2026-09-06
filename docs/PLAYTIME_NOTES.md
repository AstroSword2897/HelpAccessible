# Playtime (play-comm) Module — architecture notes (inventory snapshot)

Personal system-map snapshot as of **30 Aug 2026**. This is **not** a replacement for [`ARCHITECTURE.md`](../ARCHITECTURE.md) (Component Registry), [`MY_WORLD_PHASE_STATUS.md`](./MY_WORLD_PHASE_STATUS.md), [`PLAY_COMM_PRODUCTION_AUDIT.md`](./PLAY_COMM_PRODUCTION_AUDIT.md), or [`README.md`](../README.md). It records what a walk of the repo actually showed: what **My World = Playtime** (play-comm) *does*, where the code lives, and how a change in one place hits the rest of the codebase.

**Naming:** product copy uses **Playtime** / **My World**; code paths use **`play-comm`** under `shared/learn-and-play/play-comm/`.

---

## What this module actually does

**Playtime** is an **additive** communication layer under Learn & Play (same feature flags as the skill-tree product). It wraps existing tablet and `/play/*` UI — **no greenfield Wouter tree**. Surfaces:

- **Quiet Palette** shell (`PlayCommShell`) with client **Quiet Mode** (CSS-variable overlay; exact restore on toggle off).
- **Typed speech composer** with IndexedDB drafts (`usePlayCommDraft`); symbol tile-picker / Core 40 drawer **removed** per [ADR 006](./adr/006-play-comm-compose-removal.md).
- **AAC shadow row** — six deterministic symbol slots via `rankAacShadowSlots` (`shared/learn-and-play/play-comm/aac-shadow/`); server twin `server/play-comm/shadowRank.ts` for golden parity.
- **Fast Support tray** — mapped ids (`break`, `stop`, `help`, …) → existing `onLearnerSupport` / adaptive BREAK|STOP; **new** ids → `POST /api/play-comm/events/functional-support` only.
- **Neutral Stop** — resting state + `NeutralStopOptions`; **never** auto-navigate to `/support`.
- **help_me_say_more** suggestions and repair actions when a functional-support plan exists.

**Locked safety rules (non-negotiable):**

1. **Never** `storage.createBehaviorEvent` — no writes to `behavior_events` or behavior pipeline inputs.
2. **Never** read `behavior_events` or pattern IDs for context selection.
3. **Never** emit `SENSORY_OVERLOAD_DETECTED` from Quiet Mode (overload events stay on Talk distress tiles in `ChildTablet.tsx`).
4. **Never** force `/support` on Stop.
5. **Talk / speech / compose remain available** under Quiet Mode and all support contexts (`mergeQuietModeWithAdaptive` hard-codes access flags).
6. **Six banned scoring fields** must not appear on any play-comm payload, schema, or table column — enforced at Zod boundaries, runtime `assertNoBannedPlayCommFields`, and CI grep.

Production default: **off** unless `ENABLE_LEARN_AND_PLAY=1` (server) and `VITE_ENABLE_LEARN_AND_PLAY=true` (client). Server `/api/play-comm/*` returns 404 `FEATURE_DISABLED` when server flag off. `POST /api/learn-and-play/functional-support-events` is **410 Gone** — play-comm Postgres owns functional-support writes.

---

## Blast radius

| Change | Hits |
|--------|------|
| Edit **`bannedFields.ts`** | CI script, all route reject handlers, Zod schemas, safety contract |
| Add play-comm **HTTP route** | `shared/routes.ts`, `registerPlayCommRoutes.ts`, contracts freeze, both storage impls |
| Change **functional-support plan schema** | Partner Mirror, triage, instructional review queue copy |
| Touch **`shared/behavior/**`** | Forbidden without explicit scope — play-comm must stay additive |
| Move hooks outside approved tree | `PLAY_COMM_PRODUCTION_AUDIT.md` location rules; CI may not catch path drift |
| Wire shadow row to **inference-service** | Future canary only — today deterministic `rankAacShadowSlots` |

---

## What each folder / file group actually does

### `shared/learn-and-play/play-comm/` (~2.5k lines) — contracts + pure logic

| Area | Paths | Role |
|------|-------|------|
| **Quiet Mode** | `quietMode.ts`, `quietMode.test.ts` | Reversible CSS delta; no adaptive emit |
| **AAC shadow** | `aac-shadow/catalog.ts`, `ranking.ts`, `ranking.golden.test.ts` | Six-slot deterministic ranker |
| **Functional support** | `functionalSupport/*` | Contexts, plans, selectContext, defaults |
| **Speech / send** | `speechSession.ts`, `schemas.ts`, `apiContracts.ts` | Draft segments, child-confirmed send gate |
| **Banned fields** | `bannedFields.ts`, `bannedFields.test.ts` | Six identifiers + snake_case aliases |
| **Events** | `events.ts`, `repairActions.ts`, `helpMeSayMore.ts` | Event shapes for API + outbox-free Postgres append |
| **Errors** | `errors.ts` | `SafetyPolicyViolation` for policy rejects |

### `client/` — UI only; mount points stay thin

| Area | Paths |
|------|-------|
| Components | `components/learn-and-play/play-comm/*` — `PlayCommShell`, composer, Fast Support tray, Neutral Stop, AAC shadow row |
| Lib | `lib/learn-and-play/play-comm/*` — `dispatchFastSupport`, `stopWorkflow`, `mergeQuietModeWithAdaptive`, draft store |
| Hooks | `hooks/learn-and-play/usePlayCommDraft.ts`, `useQuietModeController.ts`, `useAacShadow.ts` |
| Layout | `PlayLayout.tsx`; tablet wiring in `ChildTablet.tsx`, `PlayModePanel.tsx` |

### `server/`

| Path | Role |
|------|------|
| `routes/registerPlayCommRoutes.ts` | All `/api/play-comm/*` handlers; banned-field reject first |
| `play-comm/shadowRank.ts` | Re-export shared ranker for golden parity |
| `storage/{db,memory}/playComm.ts` | Messages, plans, functional-support events |

---

## Database tables (migration `048_play_comm.sql`, index `049`)

| Table | Role |
|-------|------|
| `communication_messages` | Draft/sent composer segments; send requires child-confirmed segment |
| `functional_support_plans` | Context-scoped plans; `established` flag; no self-establish on child POST |
| `functional_support_events` | Append-only Fast Support / tray writes |
| `partner_response_events` | Partner mirror responses |
| `repair_action_events` | Repair action telemetry |

**No FKs** to `behavior_events`, pattern tables, or adaptive scoring tables. Migration comment points to `bannedFields.ts` — do not duplicate banned list in SQL.

---

## HTTP surface

Registrar: `registerPlayCommRoutes.ts`. Contracts: `shared/routes.ts` → `api.playComm.*`, Zod in `apiContracts.ts`. OpenAPI freeze: `contracts/http/play-comm/*.schema.json`.

| Method | Path | Notes |
|--------|------|-------|
| POST | `/api/play-comm/messages/draft` | Upsert draft |
| POST | `/api/play-comm/messages/:id/send` | 409 if no child-confirmed segment |
| DELETE | `/api/play-comm/messages/:id/draft` | Discard draft |
| GET | `/api/play-comm/aac/shadow` | Server twin of ranker (tablet uses client-side today) |
| GET | `/api/play-comm/aac/expansions` | help_me_say_more; requires established plan |
| POST | `/api/play-comm/events/functional-support` | New Fast Support ids |
| GET | `/api/play-comm/events/functional-support` | Caregiver/partner list |
| POST | `/api/play-comm/events/partner-response` | Partner mirror |
| POST | `/api/play-comm/events/repair` | Repair actions |
| GET/POST | `/api/play-comm/support-plans` | Plan list / write (caregiver) |

Gone: `POST /api/learn-and-play/functional-support-events` → **410**.

---

## Feature flags & env

| Flag | Tier | Effect |
|------|------|--------|
| `ENABLE_LEARN_AND_PLAY` | Server | When off, all `/api/play-comm/*` → 404 `FEATURE_DISABLED` |
| `VITE_ENABLE_LEARN_AND_PLAY` | Client | Dashboard nav + play-comm UI chrome; production build hides nav unless set |

**Known gap (audit):** some tablet header Break/Stop wiring may render outside strict UI flag gating — see [PLAY_COMM_PRODUCTION_AUDIT.md](./PLAY_COMM_PRODUCTION_AUDIT.md).

---

## Coupling map

```text
Fast Support tap (UI flag on)
  → dispatchFastSupport
      → mapped id → onLearnerSupport (adaptive BREAK/STOP as today)
      → new id → POST /api/play-comm/events/functional-support
  → NEVER behavior_events

Stop (header or tray)
  → stopWorkflow → resting + NeutralStopOptions
  → NEVER setLocation("/support")

Quiet Mode toggle
  → useQuietModeController → CSS vars on .lap-play-layout
  → mergeQuietModeWithAdaptive(adaptive UI contract)
  → NEVER SENSORY_OVERLOAD_DETECTED

Composer send
  → POST draft → POST send (child-confirmed segment required)
  → communication_messages.status = sent

AAC shadow row
  → rankAacShadowSlots (client) — same fn ref as server/play-comm/shadowRank.ts
  → optional GET /api/play-comm/aac/shadow (not required by tablet today)

Functional support plan (caregiver)
  → POST support-plans → enables expansions + partner copy
  → triage may enqueue instructional_review_queue (only adaptive-adjacent write)
```

**Must NOT:** import `shared/behavior/**` from play-comm paths; call `createBehaviorEvent`; add banned fields; use behavior pattern context for tray ordering.

---

## Tests & CI

| Command | Protects |
|---------|----------|
| `npm test` | `stopWorkflow.test.ts`, `dispatchFastSupport.test.ts`, `quietModePersist.test.ts`, `mergeQuietModeWithAdaptive.test.ts`, `aac-shadow/ranking.golden.test.ts`, `registerPlayCommRoutes.test.ts` |
| `npm run check:play-comm-banned-fields` | `scripts/ci-no-play-comm-banned-fields.sh` |
| `ChildTablet.headerFastSupport.test.tsx` | Header Stop → neutral options only |

---

## Open questions

- Per-child play-comm flag vs global L&P flag — audit still lists as production gap.
- When (if ever) should AAC shadow call inference-service instead of deterministic ranking?
- Partner Mirror end-to-end soak with real Postgres in staging — audit remediation tracking in [MY_WORLD_PHASE_STATUS.md](./MY_WORLD_PHASE_STATUS.md).

---

## Playtime theme RUM (household-beta)

`POST /api/learn-and-play/rum` records interactive ms and a steady 2 s rAF fps sample (after first paint, not during press bursts; iPad 8 thermal variance is expected). Read **p95** of `lap_activity_interactive_ms` (rollback if p95 > 4000 on tablet UAs in a 1 h window) and the ratio `lap_fps_below_30_total / lap_fps_sample_total` (rollback if > 0.15). Keep `LAP_ILLUSTRATED_WORLD_PERCENT=0` unless these series are scraping; if RUM is down, treat as rollback (percent → 0). Full golden screenshot matrix is **deferred**.

PromQL, alert rules and the one-step rollback live in [`runbooks/playtime-visual-rollback.md`](./runbooks/playtime-visual-rollback.md); alerts ship in [`deploy/observability/prometheus-rules.yml`](../deploy/observability/prometheus-rules.yml) under `auxel.playtime`.

---

## Related documentation

| Doc | Role |
|-----|------|
| [adr/006-play-comm-compose-removal.md](./adr/006-play-comm-compose-removal.md) | Core 40 / tile-picker removal |
| [PLAY_COMM_PRODUCTION_AUDIT.md](./PLAY_COMM_PRODUCTION_AUDIT.md) | Production gate findings |
| [MY_WORLD_PHASE_STATUS.md](./MY_WORLD_PHASE_STATUS.md) | Four-phase MVP progress |
| [LEARN_AND_PLAY_PRIVACY.md](./LEARN_AND_PLAY_PRIVACY.md) | Privacy notes |
| [PLAYTIME_DEVICE_CHECKLIST.md](./PLAYTIME_DEVICE_CHECKLIST.md) | Manual device QA (goldens deferred) |
| [ARCHITECTURE.md](../ARCHITECTURE.md) | Component Registry — Play-comm |
| [ARCHITECTURE_NOTES.md](../ARCHITECTURE_NOTES.md) | Repo-wide inventory |
