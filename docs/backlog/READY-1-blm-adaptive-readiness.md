# READY-1: the BLM and the adaptive engine, ready for many families (2026-10-29, owner)

**Why:** the production-readiness audit of `main` (2026-10-28) rated the BLM 2/5 and the adaptive engine 3/5 for
production. The owner asked to fix the BLM defects and to bring the adaptive engine to 5/5. Board rows: D-19 (first
part), D-20, D-34, D-47 to D-50.

## 1. "Done" is recorded once while the idea rests (D-47)

**The problem:**
- `POST /api/behavior/interventions/complete` treated a completion as a duplicate only when it had the same
  millisecond as an earlier one.
- A double tap, or a retried request, therefore recorded two completions. Each one:
  - counted towards "ideas done this week";
  - fed rule effectiveness ("practising");
  - ran the idea's adaptive effect on the tablet again.

**Intended behaviour:**
- **An idea rests after Done** for its cooldown, the longest `cooldownHours` of the rules that suggest it, which is
  what hides it from the list.
- **A second Done during the rest is a duplicate,** checked either side of the new completion's time. The server:
  - answers 200 with `isDuplicate: true` and the earlier completion;
  - writes nothing;
  - runs no adaptive effect;
  - does not clear the recommendation cache.
- **Two Done requests at the same moment** record exactly one completion. On Postgres the check and the insert run
  under a transaction lock for that child and idea.
- **A Done after the rest ends** is recorded as before.
- **Unchanged:** validation, ownership, the 422 for an unknown idea, and the response shape.

## 2. A crisis email retry is sent once (D-19, first part)

**The problem:**
- `retryFailedCrisisEmails` listed the failed deliveries and sent each one, with no claim.
- Every instance runs it every 5 minutes.
- A probe on Postgres reproduced it: two runners at once sent the same crisis email twice.

**Intended behaviour:**
- **Before sending,** the runner claims the row in one statement:
  `UPDATE … SET attempt_count = n + 1, last_attempt_at = now WHERE … status = 'failed' AND attempt_count = n RETURNING`.
  Only the runner that gets the row back sends attempt `n + 1`; every other runner skips it.
- **No new status and no migration.** A row stays `failed` until the send's result is recorded.
- **If the process dies after claiming and before sending,** the row is retried after the normal backoff for attempt
  `n + 1`. One attempt is used up, and the email is not lost.
- **Why this is safe:** a send is bounded by the Mailgun timeout (15 s), well below the shortest backoff (60 s). A slow
  send can't be claimed a second time while it runs.
- **Unchanged:**
  - the backoff and the attempt limit;
  - the access re-check before a retry (D-9);
  - reminders, which already claim atomically.
- **Still to do from D-19:** reminders as delivery rows; a failure before the row exists; job counters and alert rules.

## 3. Rule effectiveness can't be differenced (D-20)

**The problem:**
- The operator route released weekly counts, with small cells withheld, and trailing 8-week window counts.
- A window could be released while one of its weeks was withheld. Subtracting the released weeks from the window
  then recovered the withheld week: a small cell.
- The job ran only every 24 hours. A deployment more often than daily meant it never ran.
- Four test mutations survived:
  - M2: the route released raw weeks;
  - M3: it released window counts while the window was ineligible;
  - M5: the `apply_rate` trigger was off;
  - M9: practising and stalled ignored the review date.

**Intended behaviour:**
- **What a window would reveal:** for each released window, the route works out the remainder, meaning the window's
  items in weeks that aren't released (withheld, or not yet stored). The remainder's applied items and distinct
  households are computed from the same inputs.
- **When the remainder is withheld:** if it holds 1 to 9 applied items, or fewer than 5 households, the window's counts
  and rates are withheld as well, marked `withheld: "differencing"`. Its eligibility is still stated.
- **The job runs once at startup,** after a random delay of up to 10 minutes, so instances don't all start together.
  Then it runs daily as before. The storage lock already makes concurrent runs safe (`locked: false`).
- **Tests kill M2, M3, M5 and M9.** Each new test fails with its mutation applied.
- **Unchanged:** the thresholds, the triggers, the stored rows, and operator-only access.

## 4. The adaptive engine at scale (D-48, D-49, D-34)

### 4.1 Talk taps are coalesced (D-48)

**The problem:** each Talk tap wrote four adaptive rows in one locked transaction: a snapshot, an audit entry, an
event, and the current state. That is about 2.7 KB of rows, roughly 6 KB with indexes, against 233 bytes for the tap
itself. A child making 300 taps a day adds about 1.8 MB a day. Deleting old rows waits for legal sign-off on
retention.

**Intended behaviour:**
- **The event:** `COMMUNICATION_SUCCEEDED` gains an optional `count` (1–50, default 1).
- **The reducer:** it applies one success `count` times in a row, so the state is exactly what `count` separate events
  give. A property test proves this for every count and starting state.
- **The tablet groups successes:**
  - successes are grouped for up to 3 seconds, with at most 20 in one event;
  - the group is flushed before any other adaptive event, so the order is kept: a sensory signal or a calm break is
    never applied ahead of the taps before it;
  - the group is also flushed when the page is hidden or closed, and when the child changes.
- **What it saves:** a burst of N taps within 3 seconds writes 1 adaptive transition instead of N. The tablet still
  records every tap as its own `communication_tap`, and the BLM and Progress read those, so nothing they count changes.
- **The level shown:** the support level updates once per group (at most 3 seconds later), not after every tap.
- **Unchanged:** the policies, the gate, the golden contract, the server engine, and the CI-walled
  `server/adaptiveEngine.ts`.

### 4.2 Load evidence (D-49)

`npm run bench:engines` measures both engines on a fresh, fully migrated Postgres database that it creates and
drops, the way the backup drill does. It records:
- **BLM:**
  - the pipeline alone at 500, 2,000, 8,000 (the default cap) and 15,000 (the hard cap) events;
  - recommendations end to end on Postgres for one child at the cap, cold and from the Redis cache;
  - 50 households asking at once.
- **Adaptive:**
  - 50 children tapping at once;
  - one child's burst, serialized by its lock;
  - the rows and bytes written per tap, single and coalesced.

The results and their budgets are recorded in `docs/behavior/LOAD.md`. The benchmark refuses any database whose name
doesn't contain `bench`, and uses its own Redis key prefix.

### 4.3 Talk never hides words (D-34, decided here; the owner may reverse it)

**Decision:** `maxSimultaneousChoices` limits choices in Learn and My World only. **Talk always shows every tile of a
board.**

**Why:**
- AAC relies on motor planning: a word stays in the same place every time.
- Hiding tiles when help increases would move words, and take some away, exactly when the child is struggling.
- Talk adapts through the support level instead: density, focus and the support row. These change how the board is
  presented, not which words it holds.

**What changes:** a test that Talk renders every tile of a board even when the contract allows 2 choices, and the
contract's documentation says where the limit applies.

## 5. Clearing a child's cached recommendations works again (found by the benchmark, 2026-10-29)

**The problem:**
- Recommendation results are cached in Redis under `<prefix>:<rule set>:pipeline:<child>:…`. The rule-set segment
  was added in C-2 (`cba95d9`).
- `invalidatePipelineCache` still scanned `<prefix>:pipeline:<child>:*`, so it matched no key and removed nothing.
- Most writes also change the key (they bump the child's data revision), so they were unaffected. A learner-profile
  edit, and taps sent through the AAC service, change no key. Their recommendations stayed stale until the cache
  expired (10 minutes).

**Intended behaviour:**
- Invalidation scans the same prefix the keys are written under. Both use one constant, so they can't drift apart.
- It removes that child's results and leaves every other child's.

**Proof:** `test/system/pipeline-cache-invalidation.system.test.ts` against real Redis. It fails with the old pattern
and with a pattern that clears every child.

## 6. The default loader says when it read only part of the window (found by the benchmark, 2026-10-29)

**The problem:**
- The default event loader (`BEHAVIOR_WINDOW_LOADER=legacy`; the runbook moves to `shadow`, then `active`, after a
  soak) reads the newest 200 ABC entries and 200 tablet events.
- Its metadata said `eventsTruncated: false`, and gave the window's size as the 200 it loaded. A child with 4,000
  moments in the window was reported as fully covered.

**Intended behaviour:**
- **Real counts:** legacy metadata counts the events actually in the window (`eventsInWindowAbc`,
  `eventsInWindowTablet`).
- **Truncation flagged:** when either kind holds more than was loaded, `eventsTruncated` is true and the engine adds
  its existing `EVENTS_TRUNCATED` warning. Which ideas are chosen is unchanged.
- **Unchanged:** what is loaded (still 200 of each), and the windowed loaders.

**Proof:** `server/behaviorPhase3.eventWindow.test.ts`: ABC over 200, taps only over 200, nothing over, and through
`loadBehaviorRecommendations`. 4 mutations killed.

## Governance

- **The BLM wall is unchanged.** Nothing here edits `shared/behavior/engine/*`, `interventionRules.ts`,
  `interventionCatalog.ts`, `server/journeyEngine.ts`, `server/adaptiveEngine.ts` or `server/crisisEngine.ts`.
- **No rule, threshold or clinical meaning changes.** The adaptive reducer gives the same state for the same taps.
- **Crisis and SOS paths** keep their behaviour. Only duplicate sends are removed.
- **Privacy:** rule effectiveness releases less, never more. No new data is stored.

## Who does what

| Unit | Responsibility |
|---|---|
| `server/routes/registerBehaviorRoutes.ts` (complete handler) | Computes the idea's rest period; returns the earlier completion as a duplicate |
| `IStorage.recordInterventionCompletionOnce` (db + memory) | Checks for a completion within the rest and inserts only if there is none, atomically per child and idea |
| `IStorage.claimCrisisEmailRetry` (db + memory) | Claims one failed delivery for attempt `n + 1`, or reports that another runner has it |
| `server/crisisAlerts.ts` `retryFailedCrisisEmails` | Sends only claimed rows |
| `shared/behavior/ruleEffectiveness.ts` `windowRemainder`, `releaseWindow` | Works out what a window would reveal, and withholds it if it is a small cell |
| `server/routes/registerRuleEffectivenessRoutes.ts` | Releases windows through `releaseWindow` |
| `server/index.ts` | Runs rule effectiveness once at startup, with jitter |
| `shared/adaptive/events.ts`, `reducer.ts` | `count` on communication success; repeated application |
| `client/src/lib/adaptiveSuccessCoalescer.ts` | Groups tablet successes; flushes on time, size, another event, page hide and child change |
| `scripts/bench-engines.sh`, `scripts/bench-engines.ts` | Load evidence on a disposable database |
