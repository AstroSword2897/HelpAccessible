# Investigation, 2026-12-22: assessment showing 2 everywhere, and no suggestions after three tasks

Owner report, 2026-12-22, from :3000 (with screenshots):
- every skill-assessment domain came out as 2;
- after three tasks, no suggestions appeared;
- remove the dashboard SOS button.

**Method:**
- Read-only on :3000. Its database was copied (`pg_dump`) into an isolated database on the test Postgres (55432), and
  the engine ran there with the same code and settings as :3000.
- The caregiver workflow was then repeated in Chrome on the isolated :3106 copy (V1-13 branch), never on :3000.
- The copy and the dump were deleted afterwards.

## 1. Skill assessment: every domain shows 2

### Root cause
**The page does not default to 2.** What actually happens:
- **The page:**
  - Answers start empty (`SkillAssessment.tsx`: `useState({})`; restart sets `{}` again).
  - Each option is a controlled radio, `checked={answers[key] === value}`, so no option is checked until it is
    tapped.
  - "Next domain" stays disabled until all 12 questions in the domain are answered (`canAdvance`).
  - The page sends exactly the tapped values: `itemResponses` is built from `answers`.
- **The score per domain:**
  - It is the **average of the 12 answers, rounded to the nearest of 1, 2 or 3** (`domainScoresFromAnswers`,
    `Math.round`).
  - Any average from 1.5 up to just under 2.5 shows as 2. Natural, mixed answers almost always land there. For
    example, 5 × "Often" plus 7 × "Sometimes" averages 2.42 and shows 2.
  - A domain reaches 1 or 3 only when most of its answers sit at that end.
- **Rounding at the boundaries:** `Math.round` sends exactly 1.5 up to 2, and exactly 2.5 up to 3. Half "Rarely" with
  half "Sometimes" shows 2; half "Sometimes" with half "Often" shows 3.
- **The support level rounds again:** it is the average of the six *already rounded* domain scores (≤ 1.5 gives
  support 3, ≤ 2.5 gives 2, otherwise 1). Six 2s always give support 2 and complexity 2, which matches the saved
  result (assessment 60: all six domains 2, support 2, complexity 2).
- **The server agrees with the page:** it recomputes from the item answers (`authoritativeScoresFromSubmit`), using
  the same function.
- **Why it looks like a default:** the results page lists these rounded averages under the heading
  "Caregiver-reported responses". A "2" there reads as "you answered 2", when it means "your answers averaged out to
  the middle".

### What can't be checked from the data
- **What was actually tapped can't be confirmed.** :3000 saves no item answers: `assessment.assessment_responses` has
  0 rows in total, because `ASSESSMENT_ITEM_CAPTURE` isn't set in its environment (`server/assessment/flags.ts`;
  ADR-010 makes it opt-in).
- So whether the answers were all "Sometimes" or mixed can't be proven after the fact. The code path above rules out
  a default.

### Tests added (this branch)
- **`client/src/pages/assessment/SkillAssessment.answers.test.tsx`:**
  - Untouched: no radio is checked and "Next domain" is disabled.
  - One question unanswered: still disabled.
  - Restart clears every answer.
  - The full questionnaire sends the tapped values. All 72 item answers go out with the right codes, and the scores
    sent equal the function's result:
    - all 1s gives 1;
    - all 2s gives 2;
    - all 3s gives 3;
    - mixed 1/3 gives 2;
    - 9 × 3 + 3 × 1 gives 3;
    - 7 × 1 + 5 × 2 gives 1.
- **`shared/assessment/deterministicScoring.answers.test.ts`:**
  - all-same domains;
  - mixed domains;
  - the 1.5 and 2.5 boundaries (pinned as they are today);
  - the server's recomputation equals the page's for the same answers;
  - a forged score is replaced by the item answers;
  - the support level from six 2s;
  - the double-rounding example.
- **No thresholds or scoring were changed.**

### Owner decisions this raises (not built)
1. **What the results page shows per domain.** Suggested: keep the level, and add the answer counts underneath, for
   example "Often 5 · Sometimes 7 · Rarely 0". Rename the heading to "Your answers, averaged per area". This is
   display only, and the scoring stays the same.
2. **Turn on `ASSESSMENT_ITEM_CAPTURE` on :3000,** so future assessments can be checked answer by answer. This is
   a setting change on :3000.
3. **Whether the support level should come from the unrounded domain averages,** which removes the second
   rounding. This changes scoring, so it needs a clinical decision and isn't recommended without one.

## 2. Suggestions: the trace for the child on :3000 (copy of the data at 15:40)

| # | Stage | Count / result |
|---|---|---|
| 1 | Endpoint called by the dashboard | `GET /api/behavior/recommendations`: 5 × 200 between 15:33:21 and 15:39:18, after each Done and each page load |
| 2 | Child id resolved | The active child; the family check passed (200, not 403) |
| 3 | ABC entries in the 28-day window | 0 (the only ABC entry is from 2026-07-21) |
| 3 | Tablet events in the window | 154: 143 Talk taps on 2 days, 4 stop, 2 calm break opened, 2 calm break closed, 1 break, 1 help, 1 mode switch |
| 4 | Learn events in the window | 0. The last `prompt_*` event was 2026-08-28, and `learnAndPlay` is off in V1 (`release/v1.0.features.json`) |
| 5 | Loaded into the engine | All of the above (B1 metrics and windowing ran) |
| 6 | Patterns found | 2: `ENGAGEMENT_STEADY` (confidence 0.80) and `REGULATION_REQUESTS_FREQUENT` (0.61) |
| 7 | Thresholds | Both met. Warnings: `PROFILE_INCOMPLETE` (no learner profile) and `NO_INTERVENTION_OBSERVATIONS` |
| 8 | Rules (ideas mapped from the patterns) | 3: calm break, check noise and light, praise Talk use |
| 9 | Suppression | **All 3 suppressed by cooldown.** They were marked done at 15:33:38, 15:33:47 and 15:33:50; cooldowns are 24 h, 24 h and 48 h |
| 10 | Safety gate | Nothing left to gate (0 ideas). At 15:33:21, before the Done presses, the same 3 passed the gate and were served |
| 11 | Cache | Keyed on the child's behaviour-data revision; each Done bumps it, so every reload recomputed (consistent results) |
| 12 | Client | The response passed the client's schema (checked). The page showed "nothing new" plus "3 ideas are resting for now: they were tried recently, or aren't a good fit at the moment" |

### Root cause
- **The engine worked.** The three "tasks" were the three ideas marked done on the dashboard: the log shows
  `POST /api/behavior/interventions/complete` three times. No lesson was run on the tablet today.
- Marking an idea done starts its cooldown, by design. The two patterns found map only to those three ideas, so
  nothing else could be suggested until the cooldowns end or new observations arrive.
- **The defect is the page's wording and empty states:**
  - it never said these were the ideas just marked done, or when they come back;
  - while loading, or after a failed request, "What to do next" was an empty box;
  - the ABC Log showed nothing at all.
- **Fixed in V1-13** (branch `fix/dashboard-ideas-states`; see `docs/backlog/V1-13-dashboard-ideas-states-and-sos.md`).

### Caregiver workflow, shown in the browser (:3106, V1-13 branch)
1. Set up a new caregiver and child with the same kind of tablet activity: 270 Talk taps over 2 days and 2 calm
   breaks.
2. The engine found the same 2 patterns and served the same 3 ideas. Each passed the gate and was marked "Not yet
   checked by a behavior specialist".
3. Pressed Done and then Yes on each idea, in the browser.
4. "What to do next" then read "We've noticed some patterns, but there's nothing new to suggest right now…", followed
   by one line per idea: "<idea>: you marked this done. It can be suggested again from <date, time>."
5. ABC Log: "Suggestions" with the same sentence and "3 ideas are resting for now…" (counted only; it has no record
   of what was done).
6. With the ideas request forced to fail in the page, the section read "We couldn't load ideas right now. Your plan
   and your logs are safe.", and "Try again" loaded the ideas.
7. No SOS field or button; the crisis banner area still rendered.

### Not part of this, but seen on the same page
The Overview cards "All activity" and "Board use" read 0 while "What we've seen" reports about 193 Talk taps a day.
The cards count session logs, not tablet events. This is already on main, and it's a separate fix.

## 3. Learning and suggestions: how they connect today
- **Lessons reach the suggestion engine only through `prompt_started` and `prompt_completed` tablet events.** Those
  feed one rule, the prompt pattern in `patternDetection.ts`.
- **That rule has a known counting defect.** Starts are counted per prompt and completions per lesson (audit
  AUD-P0 #2). The fix is planned in M1: compare lesson starts with lesson ends, and add a plain caregiver notice.
- **Learn is off in V1** (`learnAndPlay: false`). So on V1 builds no lesson events exist, and lessons can't influence
  suggestions at all.
- **No path turns a finished lesson into "mastered", and none should be added.**
  - Finishing a lesson isn't mastery: a hint, a lucky tap or a repeated item all finish a lesson.
  - Mastery claims need the measurement definitions (AUD-P1) and a reviewer's sign-off on the mapping.
- **Proposed safe integration, after AUD-P0 #2 and only once Learn is on:**
  - lesson starts and ends feed only the corrected lessons-not-finished pattern;
  - its idea goes through the same gate, cooldown and sign-off as every other idea;
  - finishing three lessons never generates an idea by itself.

## 4. Requested tests: where each one is
| # | Test | Where | State |
|---|---|---|---|
| 1 | Untouched assessment has nothing selected | `SkillAssessment.answers.test.tsx` | Added |
| 2 | All 1s, all 2s, all 3s, mixed are sent as tapped and scored as defined | `SkillAssessment.answers.test.tsx`, `deterministicScoring.answers.test.ts` | Added |
| 3 | Page and server scoring agree | `deterministicScoring.answers.test.ts` | Added |
| 4 | Restart clears answers; unanswered questions block Next | `SkillAssessment.answers.test.tsx` | Added |
| 5 | Each ideas state is shown (loading, failed, awaiting review, none, resting, available, in plan) | `ideasState.test.ts`, `Overview.ideasStates.test.tsx`, `AbcLog.test.tsx` (V1-13) | Added |
| 6 | A resting idea is named only after the caregiver's own Done; contraindicated ones never | `ideasState.test.ts` (V1-13) | Added |
| 7 | Unsigned suggestions stay hidden | `AbcLog.test.tsx` ("refused as unsigned"), plus V1-13's "not reviewed yet" test | Existing plus added |
| 8 | Feature-off: Learn steps never generate ideas while `learnAndPlay` is off | Covered by the release manifest gate and the B-matrix (M1, B5) | Planned in M1 |
| 9 | RAG can't change eligibility or ranking | Matrix B10 in the conformance suite (M1/M2) | Planned |
| 10 | The gate can't be bypassed from the client (apply and complete routes re-run the gate) | AUD-P0 #5 in M0, one test per route | Planned in M0 |
| 11 | No internal ids on caregiver screens | `ideasState.test.ts`, `Overview.ideasStates.test.tsx`, existing AbcLog test | Added |
