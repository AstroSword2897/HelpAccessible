# V1-18: ideas from what the child asks for on the tablet

Owner request (2026-12-23): "the BLM framework … was designed to analyze and teach behaviors … how are you going to
provide recommendations for 'hard' moments when most of the time they were not even 'hard' … they should be provided
as per the event ingestion in terms of tracking from the RAG", then "you do not need to make it a big change", then
"yes" to the small change below. The yes covers the new pattern, its row in the walled `interventionRules.ts`, and
lifts the 2026-12-22 "no new patterns" rule for this pattern only.

## The problem (read on main 60c7dd83)
- The tablet sends 19 event types (`shared/schema.ts` `tabletEventTypeSchema`). Pattern detection reads 4 of them, and
  only as counts: Talk taps, lesson starts, lesson ends, calm-break openings.
- 7 of the 11 patterns need logged hard moments (ABC logs). A child who only uses the tablet can reach 2 patterns,
  "steady Talk use" and "calm break opened often", which give the basic ideas.
- The support requests a child makes on Talk (Help, Break, Stop, More time; `talkSupportWords.ts`) are stored as
  `help_requested`, `break_requested`, `stop_requested` and `more_time_requested`, but reach no pattern. Only a server
  metric counts them.
- RAG adds evidence to an idea and never chooses one (A-10). With no pattern, it has nothing to back up, even though the
  corpus holds a granted source about exactly these requests: the functional communication training meta-analysis
  (`docs/rag/corpus/fct-meta-analysis-2025.*`), whose claim is attached to `PRACTICE_COMMUNICATION_PHRASES` for any
  pattern (`patternId: null`).

## Intended behaviour
1. **Count.** `computePatternMetrics` counts the four support requests in the window, in
   `tabletEngagement.supportRequests`. Each event counts once. Nothing else changes in the metrics.
2. **Pattern `SUPPORT_REQUESTS_FREQUENT`.** It fires when the count is at least `SUPPORT_REQUESTS_MIN_COUNT` (3, an
   implementation default, not clinically set; the owner can change it). It is built like `REGULATION_REQUESTS_FREQUENT`:
   - severity `info`; confidence `confidenceFromCount(count, threshold, referenceScale)`;
   - evidence: count, threshold, window days;
   - title "Help, a break, more time or stop asked for often";
   - summary "Asked for help, a break, more time or stop N times on the tablet." It counts requests and says nothing
     about why the child asked (the FCT claim's limitation: never infer behavioural function from these taps);
   - caregiver name: "your child asked for help, a break, more time or to stop on the tablet several times";
   - category `engagement` (a request is communication).
3. **Idea.** One new rule row: `SUPPORT_REQUESTS_FREQUENT → PRACTICE_COMMUNICATION_PHRASES`, cooldown 24 h, no
   contraindications. The idea's text, priority (toolkit priority 110) and strategy mapping already exist and are
   unchanged.
4. **Evidence.** Pattern evidence meta `mand_training`, Moderate, matching the evidence-map policy. RAG returns the FCT
   claim for the idea, because that claim is tagged to the intervention for any pattern. No corpus change.
5. **Gate.** The new pattern-idea pair is unsigned, like every pair today. Production refuses it and hides it;
   development labels it. No sign-off is filled in.
6. **Version.** `RULESET_VERSION` becomes `blm-ruleset-11` with its fingerprint. A wall exception lists the walled
   files with `approvedBy` empty, for the owner to fill.

## Deliberately not in this change
- **Simpler, different activity and repeat requests.** Only the Learn panel sends simpler and different, and Learn is
  off in V1 (A-28). Nothing in the client sends repeat. A pattern for them could never fire in V1.
- **Distress reports.** They belong to crisis handling, not a teaching idea.
- **Double counting a Break tap.** A Break tap sends `break_requested` and opens the calm break
  (`regulation_enter_requested`). It counts once in each pattern. They describe different things ("asked for a break"
  and "the calm break opened") and lead to different ideas (practise requests, and the calm break).
- No new table, screen, Talk change, event type, idea or RAG source.

## Class and file responsibilities
| File | Change |
|---|---|
| `shared/behavior/patternTaxonomy.ts` | New id, category, label, caregiver name |
| `shared/behavior/analytics/config.ts` | `SUPPORT_REQUESTS_MIN_COUNT` and its config field |
| `shared/behavior/patternDetection.ts` | Count the four requests; emit the pattern |
| `shared/behavior/interventionRules.ts` (walled) | The one rule row |
| `shared/behavior/engine/evidenceMeta.ts` (walled) | Pattern evidence meta row (the type requires one per pattern) |
| `shared/behavior/rulesetVersion.ts` | `blm-ruleset-11` and fingerprint |
| `release/blm-wall-exceptions.json` | Wall exception, `approvedBy` empty |
| `contracts/http/behaviorRecommendations.schema.json` | Pattern id in the response enum |
| `docs/behavior-evidence-map.md`, `docs/BEHAVIORAL_LEARNING.md`, `docs/engine-behavior-inventory.md` | One row each (the inventory is regenerated) |

## Tests (red first)
- Detection: 3 support requests fire the pattern; 2 don't; each of the four types counts; other event types (calm
  break, Talk taps, distress) don't count; events outside the window don't count.
- Rules: the pattern yields `PRACTICE_COMMUNICATION_PHRASES` with the trace naming the pattern.
- Summary wording: counts only, no "why", passes the banned-copy check.
- Pipeline: a child with only tablet support requests and no ABC logs gets the idea; with signed-off enforcement it is
  refused as `unsigned_rule`.
- Ruleset: the conformance fingerprint test passes on `blm-ruleset-11`.
