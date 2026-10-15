# V1-2: Finishing a routine records no skill trials and awards no stars

_Status: implemented and tested locally; not committed (awaiting authorization). Branch
`fix/v1-routine-completion-no-skill-data` (from `origin/main` @ `a6e4ce5`)._

## 1. Problem

When the child taps **Finish** on the last step of a routine
(`client/src/pages/learn-and-play/RoutineRuntimePage.tsx:72-123` on `a6e4ce5`), the page:

1. Writes one Learn & Play **skill trial per step** through `enqueueTrial` →
   `POST /api/learn-and-play/trials`, each with `correct: true`,
   `finalHelpLevel: "INDEPENDENT"`, `firstResponseLatencyMs: 0`, `promptStepCount: 0`,
   `plannedLevel` = the builder's target complexity, `subdomainId: "dl_chores"`, `context: "game"`.
2. Awards stars (`calculateStars("INDEPENDENT", …)`) into the child's device-stored earn ledger
   and star total, and emits `stars_awarded`.

Nothing on the routine screen observes correctness, help level or latency. The only input is a
Next/Finish button. The records claim independent, correct, instant performance that was never
observed.

### Where the fabricated records go today (traced on `a6e4ce5`)

| Consumer | File | Effect of a routine "trial" |
|---|---|---|
| Domain projection, `GET /api/learn-and-play/projection` | `server/routes/registerLearnAndPlayRoutes.ts` (`snapshotsFromTrials`, `latestHelpForDomain`) | Raises the domain's `independentLevel` and `supportedLevel` to the routine's target level; sets `currentPromptLevel` to `INDEPENDENT` |
| Indices, `GET /api/learn-and-play/telemetry` | same file (`computeSDI` / `computeLPI` / `computeDCS`) | Counted as correct independent trials |
| Theme resolution, world state | same file (`collectIaIndependentLevels`, `getIaIndependentLevelsForChild`) | Counted when the routine's domain is IA |
| World activity ledger (durable, DB) | `server/playtime/worldActivityLedger.ts` | Each step counts as a completed world activity, which unlocks Playtime places |
| Required activities | `storage.markPlaytimeRequiredActivityComplete` | Credits `dl_chores` when the routine's domain is the one `dl_chores` belongs to |
| Stars | device `localStorage` (`earns`, `stars`) | Stars added to the child's total |

The in-memory trial store (`trialsByChild`) is lost on every server restart. The ledger rows and
device stars persist.

## 2. Intended behaviour

- **Finish** ends the routine: it emits the non-clinical `routine_completed` analytics event
  (`trackLapEvent`, a development-only console shim today) with a fresh `routineSessionId`, then
  returns to `/play`.
- **Finish** writes **no** skill trial, sends nothing to `/api/learn-and-play/trials`, awards no
  stars, writes nothing to the child's star ledger and emits no `stars_awarded`.
- **Next** only advances the step (unchanged).
- A missing or malformed routine still shows "Missing routine." (unchanged).
- The routine screen no longer passes a star count to `PlayLayout`. The layout's own default
  (0) is unchanged.

**Product rule recorded:** finishing a routine is not evidence of skill, independence or
correctness. A future routine event model (routine started/finished, steps marked, help or break
requested, caregiver observations) must be stored separately from skill trials and never
converted into them automatically.

### Not changed (deliberately)

- **Server.** `POST /api/learn-and-play/trials` still accepts `routineSessionId`. The field is
  part of the shared `TrialResult` type and could serve a future, genuinely observed routine
  trial. Rejecting it is a scope decision, not part of this fix.
- **Real game trials, stars and world progress** from `ActivityPlay` and other Playtime
  activities are untouched.
- **Routine builder** (`RoutineEditorPage.tsx`) still sends `targetComplexity` and `domainId`
  in the URL. The runtime no longer uses them; the URL contract is left alone until routines are
  persisted (V1-3).
- **Historical data is not rewritten.** See §3.

## 3. Governance

- **V1 product boundary:** "Do not infer independence, correctness, or skill acquisition from
  routine completion." This change removes the only place that did.
- **Rule 2 (Playtime is behaviour-blind):** no behaviour-engine code is touched.
- **Rule 5 (banned fields):** none introduced.
- **No safety or crisis path** is touched.
- **Scope:** one source file, client only. No migration, API or flag change.

**TO CONFIRM (owners):**

**Owner instruction (2026-10-09):**
- Historical data is left alone.
- Any production or staging database inspection for routine-created ledger rows needs explicit
  authorization first.
- Defaults until decided: D-1 no cleanup; D-2 no world unlock from routines; D-3 no reward.

- **D-1 (product + clinical): historical records.** World-ledger rows and device stars created
  by past routine completions remain. The ledger stores `trialId` and location but not
  `routineSessionId`, so routine-origin rows can't be told apart from game rows with the data
  that's stored. In-memory trials vanish on restart. Leave as is (recommended), or decide on a
  remediation.
- **D-2 (product): should finishing a routine unlock Playtime world progress?** Today's credit
  came only from the fabricated trials and stops with this change. If wanted, it needs its own
  non-trial event.
- **D-3 (product): any reward for finishing a routine?** If so, it must be a separately defined
  rule that is not derived from skill performance.

**Residual risk:** an already-open tab running the old bundle can still send routine trials until
it reloads.

**Side finding (not fixed here):** `offlineQueue.ts` never removes a trial from the IndexedDB
outbox after a successful post, and `replayOutbox` has no callers. Separate ticket.

## 4. Responsibilities

| Unit | Responsibility after this change |
|---|---|
| `RoutineRuntimePage` | Shows the current step; Next advances; Finish emits `routine_completed` and returns to `/play`. Writes no trials, stars or earn records |
| `enqueueTrial` / `POST /api/learn-and-play/trials` | Unchanged; receive only real activity trials |
| `PlayLayout` | Unchanged (star meter falls back to its default) |
| `trackLapEvent` | Unchanged |

## 5. Tests (written before the fix, shown failing on `a6e4ce5`)

`client/src/pages/learn-and-play/RoutineRuntimePage.test.tsx`:

1. Finish on a two-step routine sends no request to `/api/learn-and-play/trials`, leaves the
   child's `earns`/`stars` storage untouched, emits `routine_completed` and not `stars_awarded`,
   and returns to `/play`.
2. Next shows step 2 and sends no trial.
3. A missing `data` parameter shows "Missing routine."

## 6. Evidence (2026-10-09, local)

| Check | Result |
|---|---|
| New tests on `a6e4ce5` (before the fix) | **1 failed, 2 passed.** The Finish test received two `POST /api/learn-and-play/trials` bodies, each `correct: true`, `finalHelpLevel: "INDEPENDENT"`, `firstResponseLatencyMs: 0`, `subdomainId: "dl_chores"`, `plannedLevel: 3`. Next and missing-routine pass (unchanged behaviour) |
| New tests after the fix | **3 passed** |
| Mutation: emit `stars_awarded` again on Finish | **1 failed**, then restored |
| `npm run check` (tsc) | exit 0 |
| `npm run check:banned-copy` | OK (the 4 known violations are unchanged) |
| ESLint on the changed and new files | no problems |
| Full unit suite (`npx vitest run`) | 323 files passed, 3 skipped; 4,519 tests passed, 11 skipped |

**Legitimate trial paths still work (Phase 0, 2026-10-09).** On this branch,
`npx vitest run` on these files gave **6 files, 69 tests passed**:
- `offlineQueue.test.ts`;
- `completeActivityTrial.test.ts` (the `ActivityPlay` / `LocationEnvironment` trial path);
- `registerLearnAndPlayRoutes.golden.test.ts`;
- `playtimeRequiredActivities.test.ts`;
- `registerPlaytimeWorldStateRoutes.test.ts`;
- this ticket's test.

Formal assessment doesn't use the trials endpoint.

**Not verified:** the routine screen in a browser. No synthetic journey covers routines.
