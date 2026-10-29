# Adaptive UI Module — architecture notes (inventory snapshot)

Personal system-map snapshot as of **30 Aug 2026**. This is **not** a replacement for [`ARCHITECTURE.md`](../ARCHITECTURE.md) (Component Registry), [`INSTRUCTIONAL_SAFETY_LAYER.md`](./INSTRUCTIONAL_SAFETY_LAYER.md), or [`README.md`](../README.md). It records what a walk of the repo actually showed: what the adaptive UI module *does*, where the code lives, and how a change in one place hits the rest of the codebase.

---

## What this module actually does

The **Adaptive UI Module** event-sources a per-child **state vector** and derives a **tablet UI contract** — what the child can see and do right now (visible modes, choice count, landscape, pace/load metrics, allowed/forbidden actions). It is **not** the behavioral recommendation audit trail and **not** the permission log for instructional decisions (that is `instructional_decisions` per ADR 004).

Flow: tablet/ABC/caregiver events → `POST /api/adaptive/event` (or internal `applyAdaptiveEvent`) → shared **reducer** updates state vector → **policies** evaluate thresholds → **landscape** selected → **UI contract** derived → **instructional-safety** `evaluate` (always `applied: false`) then `commit` (only writer of `applied: true` rows) → Postgres snapshot + audit in one transaction (`pg_advisory_xact_lock(childId)`).

**Locked invariant:** `communicationAlwaysAvailable: true` is a **Zod literal** in `shared/adaptive/uiContract.ts` — Talk / communication must never be removed from the contract. CI bans adaptive policies from reading `interactionTolerance` (construct name grep). The caregiver **Adaptive Explainability** page (`/dashboard/adaptive`) shows landscape, session load, policy trace, and committed instructional decisions — not raw scoring vectors or banned cognitive construct names.

Adaptive runs **parallel** to the behavior pipeline: ABC create may emit `SENSORY_OVERLOAD_DETECTED` without failing the ABC write; adaptive failures are logged, not propagated to the primary write.

---

## Blast radius

| Change | Hits |
|--------|------|
| Add/rename a **landscape** | `landscapes.ts`, instructional allowlist, Talk invariant tests, tablet mode visibility |
| Change **policy thresholds** | Which events flip landscape; golden `policies.test.ts`, `adaptiveEngine.test.ts` |
| Change **UI contract fields** | Client tablet rendering, Explainability page, Zod compile errors everywhere |
| Bypass **`commit`** for apply | CI failure (`check:instructional-all`); unauthorized instructional writes |
| Rename **`adaptive_events`** usage as permission log | ADR 004 violation; instructional boundary scripts |
| Change **sequence / eventId** semantics | Idempotent replay, read-model pairing, storage parity tests |

Configuration **complexity → pace/choices** on `child_profiles` couples to adaptive baseline via `instructional_support` JSONB — one knob, two effects (disclosed in Configuration UI).

---

## What each folder / file group actually does

### `shared/adaptive/` (~1.2k lines) — pure domain; imported by client + server

| File / area | Role |
|-------------|------|
| `events.ts` | 13 event types (`BASELINE_INITIALIZED`, `SENSORY_OVERLOAD_DETECTED`, `COMMUNICATION_SUCCEEDED`, …) |
| `reducer.ts` | Deterministic state vector transitions from envelopes |
| `policies.ts` | Threshold rules; **must not** read `interactionTolerance` |
| `landscapes.ts` | `CALM_REGULATION`, `STRUCTURED_AAC`, `ADAPTIVE_DEFAULT`, `MINIMAL_OVERLOAD`, … — allowed/forbidden actions per landscape |
| `uiContract.ts` | Derives `DerivedUiContract`; `communicationAlwaysAvailable: z.literal(true)` |
| `model.ts` | Action IDs, density/intensity enums, choice clamp, metrics |
| `snapshots.ts` | Snapshot/audit shapes paired with `shared/schema` |
| `guards.ts` | Freeze helpers for immutable contract values |
| `replay.ts` | Replay state from audit history (tests + explainability) |
| `constants.ts` | Schema versions, max choices cap |
| `llm.ts` | Stub / forbidden path — adaptive ranking is not LLM-driven |

**Impact.** Client imports `DerivedUiContract` for tablet rendering; a breaking Zod change fails `tsc` on both tiers immediately.

### `shared/instructional-safety/` — gate (not part of adaptive folder but load-bearing)

| File | Role |
|------|------|
| `evaluate.ts` | Permission check; always returns `applied: false` |
| `commit.ts` | **Only** production writer of `instructional_decisions` with `applied: true` |
| `gate.ts` | `resolveGatedAdaptiveView` — landscape/actions pass through before client |
| Strategy registry | Approved rows with dual reviewers; CI blocks draft strategies on auto-apply paths |

Adaptive engine **must** call `commit` after `evaluate`; crisis/SOS stay **outside** the gate.

### `server/adaptiveEngine.ts` — adapter + instructional coupling

- `getAdaptiveReadModel` — pairs audit with snapshot only when `sequenceNumber` matches; else recomputes contract from state.
- `applyAdaptiveEvent` — delegates locked transition to `storage.createAdaptiveStateTransition`, then instructional `commit`.
- **Concurrency:** duplicate `eventId` → idempotent replay; same-child applies serialize via advisory lock / Memory queue.

### `server/routes/registerAdaptiveRoutes.ts`

| Method | Path |
|--------|------|
| GET | `/api/adaptive/state` |
| GET | `/api/adaptive/history` |
| POST | `/api/adaptive/event` |

### `server/storage/{db,memory}/adaptive.ts`

Inserts `adaptive_state_snapshots`, `adaptive_audit_events`, updates `adaptive_state_current` / legacy `adaptive_events` fact log. Unique `(childId, sequenceNumber)` on snapshots; unique `eventId` on audits (migration `033`).

### `client/`

| Surface / hook | Path |
|----------------|------|
| Adaptive Explainability | `pages/dashboard/AdaptiveExplainability.tsx` |
| Child tablet | `ChildTablet.tsx` — consumes UI contract; must not hide Talk locally |
| `use-adaptive-state` | `hooks/use-adaptive-state.ts` |
| `use-instructional-safety` | `hooks/use-instructional-safety.ts` — review queue + decisions |
| `mergeQuietModeWithAdaptive` | play-comm lib — max-restrictive merge when L&P on |

---

## Database tables

| Table | Role |
|-------|------|
| `adaptive_state_snapshots` | Versioned state vector + sequence |
| `adaptive_audit_events` | Per-event audit trail; unique `eventId` |
| `adaptive_state_current` | Read-model pointer (v2) |
| `adaptive_events` | Raw fact log — **not** the instructional permission log |
| `adaptive_state_checkpoints` | Checkpoint metadata |
| `instructional_decisions` | Append-only permission log (via `commit` only) |
| `instructional_review_queue` | Human review rows |
| `child_profiles.instructional_support` | Wait time, prompt fade, modalities to avoid |
| `child_profiles.instructional_pilot_opt_in` | Per-child pilot flag |

Migrations: `007`, `033`, `043`–`046`. Backfill script: `npm run backfill:adaptive-current`.

---

## Feature flags & env

| Var | Effect |
|-----|--------|
| `DATABASE_URL` | Required for durable adaptive state in production |
| (none dedicated) | Adaptive is always on; instructional pilot gated per child + registry approval state |

Learn & Play **Quiet Mode** merges with adaptive contract at maximum restrictiveness when `VITE_ENABLE_LEARN_AND_PLAY` is on — Quiet never emits `SENSORY_OVERLOAD_DETECTED`.

---

## Coupling map

```text
POST /api/adaptive/event  OR  internal applyAdaptiveEvent (from ABC/tablet routes)
  → load baseline
  → storage.createAdaptiveStateTransition (advisory lock)
       → reducer → policies → landscape → uiContract
       → INSERT snapshot + audit (one txn)
  → instructional evaluate (applied: false)
  → instructional commit (only applied: true writer)
  → getAdaptiveReadModel → client tablet / Explainability

ABC create (behavior module)
  → applyAdaptiveEvent(SENSORY_OVERLOAD_DETECTED) best-effort
  → failure logged; ABC row still persisted

Play-comm Quiet Mode (client only)
  → mergeQuietModeWithAdaptive(adaptiveContract, quietDelta)
  → CSS overlay; never writes adaptive_events for overload

Crisis / SOS
  → outside instructional evaluate — direct crisisEngine path
```

**Must NOT:** hide Talk in client without server contract change; write `applied: true` outside `commit.ts`; use `adaptive_events` as permission log; read `interactionTolerance` in policies.

---

## Tests & CI

| Command | Protects |
|---------|----------|
| `npm test` | `shared/adaptive/*.test.ts`, `server/adaptiveEngine.test.ts`, `adaptiveStorageParity.test.ts` (opt-in Postgres) |
| `npm run check:instructional-all` | Commit boundary, draft strategies, ML denylist, banned construct names |
| CI greps | No `interactionTolerance` in adaptive policies |

Key invariant test: after `SENSORY_OVERLOAD_DETECTED`, Talk remains in `visibleModes` and `communicationAlwaysAvailable` stays true.

---

## Help must be able to go up and down (fix, 2026-10-28)

**What was wrong (measured live on a locked tablet, the separate test environment, child SU-002):** #260 wired the
support level into Talk, but in real use the level could only ever be "maximum help", and never moved:
1. **The assessed level never reached the tablet.** A locked tablet gets 403 on `GET /api/skill-assessment` (it isn't
   on the child-mode allowlist), so `supportLevel` silently fell back to 2 for every child.
2. **Sensory load never came down.** `SENSORY_OVERLOAD_DETECTED` sets `sensoryLoad[channel]`, and nothing lowered it.
   One event at ≥ 0.85 kept the gate choosing `MINIMAL_OVERLOAD` (density low), so `supportLevelUi` always added help.
   The usual source is a high-intensity ABC entry with a sound or sensory tag, which sends intensity 0.85.
3. **A child's own words counted as strain.** Every Talk tap raised `sessionDemand` (+0.02 per success, +0.03 per
   playback). With Learn & Play off, nothing in V1 lowered it, so it climbed to 1.0. "Fade help" (load ≤ 0.5) was
   impossible, and the more a child communicated, the further away fading got.
4. **The tablet never sent `SESSION_STARTED`,** the event that resets session demand.
5. **Old ABC entries drove the live tablet.** A moment logged days later still pushed "sensory overload" into the
   child's current session.

Measured: after 30 successful communications, success was 1.00 and stability went from 0.23 to 0.53, yet the board
stayed at level 3 (`adaptation: increased`).

**What it does now:**
- **The baseline:** `GET /api/adaptive/state` includes `assessmentSupportLevel` (the latest assessment's 1–3, or
  null). A locked tablet may read that route. The tablet uses it as the baseline and doesn't call the assessment route.
- **Sensory load comes back down** on events that show the child settling. Each lowers every channel, by these steps:
  - calm-break exit (`REGULATION_EXIT_REQUESTED`): −0.30;
  - a new session (`SESSION_STARTED`): −0.30;
  - a successful communication: −0.05.

  A new distress tile or ABC sensory entry raises it again, so help still increases when there's a real signal.
  Silence changes nothing: there's no timer.
- **Own words aren't demand:** `COMMUNICATION_SUCCEEDED` and `VOICE_PLAYBACK_REQUESTED` no longer raise
  `sessionDemand`.
- **The tablet sends `SESSION_STARTED`** once each time Talk opens for a child.
- **Only recent moments:** an ABC entry sends its sensory signal to the adaptive engine only when the moment happened
  in the last 60 minutes. Older entries still count for patterns and the BLM.

**Unchanged:**
- the policy thresholds;
- the one-step-at-most rule in `supportLevelUi`;
- `communicationAlwaysAvailable`;
- the BLM and clinical logic.

**Proof:**
- reducer tests for each decay and demand change;
- tablet tests: `SESSION_STARTED` is sent, and the assessed level from adaptive state is used;
- a route test: an old ABC entry sends no adaptive event;
- the live probe re-run: help fades as the child communicates calmly, and rises again after a sensory signal.

## Grouped successes, ordered sends, and Talk keeps every word (2026-10-29, READY-1)

- **Grouped successes:** a burst of Talk taps (up to 3 s, 20 per event) is sent as one `COMMUNICATION_SUCCEEDED` with
  a `count`. The reducer applies that many successes in a row, so the state equals the same number of single events
  (property test). Every tap is still its own `communication_tap`.
- **Ordered sends:** the tablet sends adaptive events one at a time, in order. A pending group goes first, before any
  other event, on page hide, and on a change of child.
- **Bytes per tap:** about 5.2 KB with single events, 1.1 KB grouped by 5 (`npm run bench:engines`).
- **Talk keeps every word:** `maxSimultaneousChoices` applies to Learn and My World only. Talk adapts through the
  support level, so words keep their places (D-34, decided in READY-1 §4.3).
- **Proof:** see `docs/backlog/READY-1-blm-adaptive-readiness.md` §4.

## Open questions

- Should pattern detections (`STABILITY_SIGNAL_RECORDED`) auto-emit from the behavior pipeline, and who owns that wiring?
- Is `adaptive_events` still needed long-term once stream consumers replace in-process handlers ([EVENTS.md](./EVENTS.md) Phase 6)?
- Instructional pilot and auto-landscape flags still gate which landscapes auto-apply beyond safety-critical allowlist entries.

---

## Related documentation

| Doc | Role |
|-----|------|
| [INSTRUCTIONAL_SAFETY_LAYER.md](./INSTRUCTIONAL_SAFETY_LAYER.md) | Gate overview |
| [adr/004-instructional-safety-decision.md](./adr/004-instructional-safety-decision.md) | Engines propose; commit applies |
| [INSTRUCTIONAL_SAFETY_REGISTRY.md](./INSTRUCTIONAL_SAFETY_REGISTRY.md) | Draft strategy registry |
| [BEHAVIORAL_LEARNING.md](./BEHAVIORAL_LEARNING.md) | Parallel ABC/tablet event sources |
| [ARCHITECTURE.md](../ARCHITECTURE.md) | Component Registry — Adaptive Domain |
| [ARCHITECTURE_NOTES.md](../ARCHITECTURE_NOTES.md) | Repo-wide inventory |
