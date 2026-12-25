# Caregiver guidance on Overview (consolidation package 4)

Status: proposed with PR "feedback consolidation 4/6". Builds on ADR-019 (#282), lineage (#284) and journey
authority (#283). Review findings F-04 (three advice surfaces) and F-07 (feedback limited to Done).

## 1. Intended behaviour

### One guidance section, four parts

Overview had three places telling a caregiver what to do: the learner journey, "Your weekly support plan", and
"What to do next". They become one section, **"This week"**, with four parts in a fixed order:

| Part | Shows | Source | Never shows |
|---|---|---|---|
| **What we've seen** | Journey window summary; the patterns the BLM detected, each with its title and the engine's own sentence (counts of what was logged, never why; GUIDE-1); skill progress and stats; the latest assessment (date, support level, area needing most support); the saved assessment summary | `GET /api/behavior/journey` (caregiver view, #283), `GET /api/behavior/recommendations` (`patterns`), `GET /api/skill-assessment` | Next steps, function guesses, usage targets |
| **In your plan** | Active care-plan items: the idea, your goal, next check-in, last done, Done, and "How did it go?" | `GET /api/care-plan/items`, ranked feedback, outcomes | Items that need review (they move to the next part) |
| **Needs review** | Plan items the BLM marks stalled; plan items whose latest report is "Didn't help", "Not a fit" or "Needs support"; an assessment-recommended tablet complexity that differs from the applied one | The same sources plus `GET /api/behavior/outcome-reports` | Clinical conclusions |
| **What to do next** | BLM recommendations behind the safety gate that are **not already in the plan** | `GET /api/behavior/recommendations` | Ideas already in the plan (each idea appears once), journey or assessment advice |

"Add to care plan" adopts the ideas shown in "What to do next" (the first three new ideas), as before.

The instructional review queue, the tablet's support requests, the crisis banner and SOS stay where they are: they
are different jobs, not advice.

### Usage targets removed

The weekly plan's activity nudges are removed: "Practice Talk ... (aim for 2–3 uses this week)", "Start a short Learn
lesson" and "Generate live tablet activity ... that power this dashboard". Each one asked for more of the data the BLM
and the dashboard then read, so the system would be steering what it measures. Talk stays available and encouraged by
the tablet itself, with no target. The page tests fail if any of these targets returns (the banned-copy scan
bans clinical words, not phrases, so it is not the right guard).

The remaining setup steps are not advice: "Run the skill assessment" appears in *What we've seen* when there is no
assessment; a complexity mismatch appears in *Needs review* with a link to Configuration. The "Review configuration"
filler card is dropped.

### Caregiver outcome reports (F-07)

Each plan item has "How did it go?" with the five approved reports (ADR-019 §4): **Tried it, Helped, Didn't help,
Not a fit, Needs support**. A report:

- is stored in its own table (`caregiver_outcome_reports`, migration 087), never as a completion;
- does not count as Done, does not start a cooldown, does not touch adaptive state, and does not invalidate the BLM
  pipeline cache;
- is never read by the BLM (eligibility, ranking, confidence, patterns), crisis, or rule effectiveness. A test scans
  those modules for any reference;
- names the care-plan item it is about when there is one; the item must belong to the child **and** be for the same
  intervention.

The newest report about a plan item is shown on it ("You said: Helped, Mon, Nov 23"): one that names the item, or one
about the same idea that names no item. The three review reports move the item to *Needs review*. The placement reads
the newest report per (idea, plan item) **at any age** (the list endpoint's `latest`), so a review report never quietly
expires; the dated `reports` list stays windowed (28 days by default, up to 90).

**A report from a previous plan (D1, owner decision 2026-12-21; `docs/backlog/D1-previous-plan-report-suggestions.md`).**
When a plan replace removes the item a report was about, the report keeps that item (`previous_plan_item_id`) and the
replace (`previous_plan_replace_id`, migration 091). It is never the new item's "You said", and it never moves an item
to *Needs review*. It is shown once, as a suggestion, on the plan item for the same idea or, when the idea is not in
the plan, on its card in *What to do next*:
"From a previous plan · You said: Helped (Mon, Dec 7) · That plan was replaced on Mon, Dec 14. It had: …" (the old
plan's goals, at most five, then "and N more"). The replace records are read for the child only.

A plan item whose idea is still recommended keeps what its card showed: why the BLM suggests it and the sources
(when source evidence is on). "Last done" takes the newest completion from the BLM's feedback, the 7-day completion
list (so it shows right after Done, while the idea rests) and the adherence map.

### Completion association (from the review's package 2 list)

Done on a plan item, or on a recommendation whose idea is in the plan, now sends that item's `carePlanItemId`, so the
completion is recorded against the right item. The completion route refuses (422) a `carePlanItemId` whose item is
for a different intervention.

**Done takes the item out of the plan (GUIDE-1, owner request 2026-12-24: "after I mark a task done it should
disappear").** When Done names a plan item, the route also sets that item's status to `completed`
(`completeCarePlanItem`). The page refetches the plan items after Done, so the item leaves *In your plan* at once.
The idea rests for its cooldown as before, and can then be suggested again. The "why" line on cards and plan items
is the engine's sentence for each triggering pattern (`whyLines`), with the plain pattern name as the fallback.

### "Are you sure?" before Done (owner request, 2026-12-08)

Pressing **Done**, on a suggestion card or on a plan item, now opens a small question before anything is recorded.
- **What it asks:** "Are you sure?", naming the idea ("Mark *Show what's coming before a change* as done?").
- **The two answers:** **✓ Yes** (check mark) and **✗ No** (X).
- **Yes** records the completion exactly as Done did before: same request, same toast, same cooldown.
- **No**, Escape or tapping outside closes the question and sends nothing.

A slip of the finger no longer records a completion that would start a cooldown and change "Last done". Both buttons
share one component, `ConfirmDoneButton`, so the wording is the same everywhere. While a request is pending, Done
still ignores presses, as before.

## 2. Governance

- **ADR-019 §4 invariant:** a caregiver report is outcome context, not clinical validation, and never a BLM input. The
  isolation test enforces it. Changing it needs a new ADR and professional sign-off.
- **No walled files change.** `shared/behavior/engine/**` and `interventionRules.ts` are untouched; no rule-set bump.
- **Copy:** labels come only from `feedbackContract.ts` (owner-approved 2026-11-22). New sentences are plain language
  and claim no result.
- **Data:** reports are child data. The table is keyed by `child_id` and listed in `CHILD_ID_TABLES`, so account
  deletion removes it. No free text is stored (no notes field), so nothing identifying is written.
- **Talk independence (INV-1):** nothing in Talk reads reports or guidance; a failed report request shows an error
  toast and changes nothing else.

## 3. Responsibilities

| Unit | Owns |
|---|---|
| `shared/behavior/feedbackContract.ts` (#282) | Report vocabulary and labels |
| `shared/behavior/outcomeReportSchemas.ts` | Request and response schemas for reports |
| `migrations/087_caregiver_outcome_reports.sql`, `shared/schema.ts` | The table |
| `server/storage/{db,memory}/outcomeReports.ts` | Insert and list reports |
| `server/routes/registerOutcomeReportRoutes.ts` | `POST`/`GET /api/behavior/outcome-reports`: caregiver auth, ownership, item check |
| `client/src/lib/caregiverGuidance.ts` | Pure placement: which plan items go to *In your plan* or *Needs review*; which ideas are new; latest report per idea |
| `client/src/components/guidance/*` | The section (`CaregiverGuidance`) and its parts: `ObservedPart`, `PlanParts` (plan, review, report control), `NextPart` |
| `client/src/components/guidance/ConfirmDoneButton.tsx` | Done with its "Are you sure?" question (✓ Yes / ✗ No); used by plan items and suggestion cards |
| `client/src/hooks/use-outcome-reports.ts`, `use-guidance-actions.ts` | Fetch the plan and reports; the buttons' mutations, toasts and cooldowns |
| `client/src/pages/dashboard/Overview.tsx` | Fetches and composes; no placement logic |

## 4. Tests

- Placement: stalled → review; latest review report → review; a later "Helped" moves it back; in-plan ideas are not
  in *What to do next*; a mismatch is a review entry.
- Routes: auth, caregiver only, ownership, unknown intervention, item from another child (403), item for another
  intervention (422), invalid report (400); a report creates no completion and leaves the pipeline cache alone.
- Completion route: a mismatched `carePlanItemId` is refused.
- Done confirmation: Yes records once; No, Escape and a pending request record nothing; plan item and suggestion
  card both ask.
- Isolation: no BLM, crisis or rule-effectiveness module references outcome reports.
- Overview: one "This week" section with the four parts in order; no usage target; journey next steps not rendered;
  an idea in the plan appears once.

## 5. Known limits

- A plan item whose idea is no longer recommended and was last done more than 7 days ago shows no "Last done" (no
  source carries it to the page yet).

- An idea not in the plan can't be reported on from Overview (its card has Done only); reports are about plan items.
- "Stalled" comes from the BLM's feedback, which exists only for ideas currently recommended. A plan item whose idea
  is no longer recommended moves to *Needs review* only by a caregiver report.
