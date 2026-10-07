# AUX-91: Cut over Configuration + Child Tablet adaptive consumption

Jira: Task · High · In Progress · labels: personalization, phase-5, rollout.
Repository baseline: `main` @ `9167fcc`.

## Acceptance criteria vs. the repository

| Criterion | Evidence | Status | Action |
|---|---|---|---|
| (description) Point Configuration and Child Tablet at personalization-service | No personalization-service and no routing flag; `server/routes.ts:50` registers the adaptive routes in the monolith | Blocked (AUX-88 service, AUX-87 data) | — |
| (AC) "One clean week in production with adaptive behavior unchanged from the child's perspective" | No production environment. "Unchanged" had no measurable definition | Unverifiable; this PR adds the oracle a definition can point to | DR-16 |

## What this PR does (tests and test fixtures only; no application change)

- **Cutover oracle (F-1a): `server/adaptiveEngine.golden.test.ts`.**
  - It replays a fixed corpus through the monolith engine, making the same calls as
    `POST /api/adaptive/event` and `GET /api/adaptive/state`.
  - It compares every `uiContract` the child would receive with
    `server/__golden__/adaptive-ui-contract.golden.json`. That's 18 cases and 150 contracts.
  - The corpus covers 3 baseline profiles and 4 flag settings: production, pilot (auto-landscape
    with the child opted in), safety-critical halt, and pilot halt.
  - It has 7 event sequences that send 15 of the 16 event types, plus both sides of the 0.85
    sensory threshold for sound and visual. The 16th, `BASELINE_INITIALIZED`, is never sent: it's
    the snapshot the GET builds before any event, and every case records it as its first step.
  - At every step, the GET read model must equal what the POST returned.
  - The clock is fixed and the four safety flags are stubbed. Flags exported in the shell, the time zone
    and the date (checked past the registry's 2027-08-15 review date) don't change the result.
  - A personalization-service path must reproduce the golden file exactly.
  - The golden changes only on purpose: `UPDATE_ADAPTIVE_GOLDEN=1 npx vitest run
    server/adaptiveEngine.golden.test.ts`, then review the diff.
  - **Mutation evidence:** each of these fails the oracle:
    - a reducer delta;
    - a landscape's allowed actions;
    - the GET path drifting from the POST path;
    - auto-applying decisions that need human review;
    - three sensory-threshold changes (0.85 → 0.7, `>=` → `>`, and ignoring the visual channel).
- **Fixture conformance (F-1b): `test/mswFixtures.contract.test.ts`.**
  - Each default MSW handler in `test/setup.ts` gets a request that its route's own input and query
    schemas accept.
  - The response must parse with the schema `shared/routes.ts` declares for the returned status. It
    must also carry no field that schema doesn't know.
  - A new handler without a sample fails the test, and so does a sample whose handler or route is gone.
  - Two extra checks cover gaps the schemas leave open:
    - `child-profile` is typed `z.custom` (it accepts anything), so its fixture must carry every
      `child_profiles` column. The server returns the row as stored.
    - The default adaptive read model must show the contract the server derives from the fixture's
      own snapshot.
  - **Mutation evidence:** each of these fails the test: a wrong type, an extra field, an undeclared
    status, a nested enum value, and a new handler.
- **Drift found and fixed in `test/setup.ts`:**
  - The child-profile fixture lacked 6 of the 15 columns: `instructionalSupport`,
    `instructionalPilotOptIn`, `screenTimeSettings`, `playtimeEnabled`, `dateOfBirth` and
    `behaviorDataRevision`. They now hold the columns' defaults for a new child, which are the values
    the client already falls back to.
  - The adaptive fixture offered 5 actions with a 4-choice cap, including `openAsl`. For that
    snapshot the server offers `communicate`, `startPrompts`, `startGames` and `playVoice`. Its
    metrics also didn't follow from its state.
  - No client code reads `openAsl`. The full unit suite passes after the change (4,396 tests).

## What the oracle shows about today's behaviour (no change made)

1. **Only two landscapes ever reach the child.** Under every flag setting in the corpus, the contract
   is `ADAPTIVE_DEFAULT` or `MINIMAL_OVERLOAD`.
   - **Never reach the contract:** `CALM_REGULATION`, `STRUCTURED_AAC` and `FOCUSED_LEARNING`,
     single focus and transition gating. They're evaluated and logged as decisions only.
   - **Why:**
     - every strategy registry row is `emerging` evidence with `requiresHumanReview`
       (`shared/instructional-safety/strategyRegistry.ts`);
     - `canAutoApply` (`shared/instructional-safety/commit.ts`) never applies such a decision without
       `reviewQueueApproved`;
     - the adaptive engine never passes `reviewQueueApproved`;
     - a review-queue approval (`registerInstructionalSafetyRoutes.ts:112`) writes a decision row
       that the engine's view doesn't read.
   - The pilot cases are therefore identical to the production cases. Owner question: DR-17.
2. **A sound or visual overload at or above 0.85 doesn't clear on its own.**
   - **What doesn't lower it:**
     - `SESSION_STARTED`, regulation entry or exit, and stability signals leave `sensoryLoad`
       unchanged;
     - a baseline reconcile keeps the higher of the current and baseline values
       (`reconcileAdaptiveStateWithBaseline`).
   - **What does:** only a later `SENSORY_OVERLOAD_DETECTED` on the same channel with a lower
     intensity. Today those come from a low- or medium-severity ABC intensity-episode log (0.35 or
     0.6, `registerBehaviorRoutes.ts:139-152`) or, for visual only, a distress tile (0.7).
   - **Effect:** until then the child stays in `MINIMAL_OVERLOAD`, with Learn and Play hidden. The
     state is stored, so this carries across sessions.
   - **Two corpus cases show it:**
     - `typical/*/overload`: the layout stays after regulation exit and a 0.7 stability signal;
     - `typical/production/visualThresholds`: the case ends in `MINIMAL_OVERLOAD` after a 0.85
       visual overload.
   - Owner question: DR-18.

## Limits of this PR

- **The adaptive event fixture is still static.** `POST /api/adaptive/event` returns the unchanged
  baseline read model (sequence 0); the server returns the new event's snapshot. Client tests that
  depend on the result of an event register their own handler.
- **The conformance test checks shapes, not values.** It checks the shape of each fixture, and the
  adaptive contract against its own snapshot. It doesn't check that other fixture values are ones
  the server would choose.
- **Two routes are listed without a check, with the reason in the test:**
  - `/api/auth/me`, because `authApi.me` declares no response schema;
  - the retired `POST /api/learn-and-play/functional-support-events`, which has no `shared/routes.ts`
    entry.

## Decisions for owners (TO CONFIRM)

- **DR-16 (product / architecture): define "unchanged from the child's perspective".**
  - Proposed AC wording: "For the AUX-91 golden corpus, the personalization-service path returns a
    `uiContract` identical to `server/__golden__/adaptive-ui-contract.golden.json` at every step. In
    production shadow comparison, zero `uiContract` divergences for 7 consecutive days."
  - The 7 days need an environment that doesn't exist yet.
- **DR-17 (safety / product): are registry-gated layouts meant to never reach the child?**
  - The options:
    - keep today's behaviour, so only the safety allowlist, the choice floor and learner requests
      change the layout;
    - let a review-queue approval feed back into the adaptive view.
  - The second option is a safety-policy change under ADR-004, not engineering. The oracle pins
    today's behaviour either way.
- **DR-18 (safety / product / clinical): how should a high sensory load clear?**
  - The options:
    - keep it until a later lower reading on that channel (today);
    - decay it over time;
    - reset it at session start;
    - let a caregiver clear it.
  - Any change alters what the child sees, so it needs an owner decision and a deliberate golden update.

## Definition of done for the ticket

- This PR merged with both tests green in CI (`npm test` runs both files).
- DR-16 answered and the Jira AC updated with a measurable definition.
- After AUX-88: the same golden run against the service path, plus the production shadow week.
