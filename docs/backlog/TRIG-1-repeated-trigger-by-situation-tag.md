# TRIG-1: a repeated trigger is spotted from its situation tag, not only from identical wording (owner, 2026-12-25)

## What was wrong

Found in a caregiver walkthrough on the isolated :3106 copy.

- **Scenario A:** three entries with exactly the same words ("Told it was time to turn off the iPad" →
  "Screamed and threw the iPad"), tagged "transition". The engine found the repeated trigger and suggested "Show
  what's coming before a change".
- **Scenario B:** the same situation three times, tagged "transition", but worded the way people really write
  ("Time to leave the park", "Had to stop the video", "Asked to come to dinner"). The engine found no repeated
  trigger, so it never suggested the schedule, the quiet spot or asking for a break.

The cause: repeated triggers are grouped by the exact text of what happened before *and* the exact text of what
the child did (`buildTriggerLoops` in `shared/behavior/patternDetection.ts`, after trimming, lower-casing and
collapsing spaces). Any change of wording splits the group.

The owner approved grouping by the situation tag.

## Intended behaviour

| Entry | Grouped by |
|---|---|
| Carries a situation tag: "transition", "demand" or "denied" | That tag. If it carries more than one, the first in this order: transition, demand, denied |
| Carries no situation tag | As before: its exact (normalised) before-and-did text |

- **What counts:** the same entries as before (the correlation severity scope). The rest is unchanged:
  - at least 2 entries make a repeated trigger;
  - at least 3, with at least 30% rated high, make it escalating;
  - only the top 5 groups are kept, and the top 2 become patterns.
- **The example shown for a tag group** is the most recent entry's "before" and "did" text. The entries' wording
  differs, so the summary names the tag, not one wording. For example:
  > Logged 3 times in 28 days, each tagged "transition", before a hard moment (most recently "Asked to come to
  > dinner" before "Hid under the table"). This counts entries; it does not show why it happens.
- **The pattern's evidence** carries `situationTag`. The suggestion sentence (GUIDE-2) then says what is true for
  the group, for example:
  > You logged 3 hard moments tagged "transition" in the last 28 days, most recently "Asked to come to dinner"
  > before "Hid under the table". Before the next transition, show Bea what comes next: a picture schedule, a
  > first-then card, or a countdown.

  It never claims the same words were logged each time.
- **Other tags are not situation tags.** "noise", "sensory", "fatigue", "hunger" and "social" describe the setting
  or the child's state, not what happened just before. They keep their existing route: a tag on several
  high-rated moments, which suggests "Check noise, light, and what's being asked" and "Log the next hard moment,
  with tags".
- **Known limit:** the same words tagged on some entries and not on others count as two groups. Tagging
  consistently gives the clearest result.

## Governance

- **This is a BLM behaviour change.** The owner approved it on 2026-12-25.
- **Not walled:** `patternDetection.ts`, `patternTaxonomy.ts` and the client helper are outside the wall. No change
  to `interventionRules.ts`, `shared/behavior/engine/*` or any rule mapping.
- **Additive:** `situationTag` is an optional evidence field, so older stored evidence still parses.
- **Other parts that read the loops** (`inferenceEngine.ts`, `engine/inferenceValidation.ts`) read
  `antecedentNorm`. A tag group gives the most recent entry's normalised text there, so they keep working
  unchanged.

## Responsibilities

| Unit | Change |
|---|---|
| `shared/behavior/patternDetection.ts` `buildTriggerLoops` | Groups by situation tag; the most recent entry is the example; the loop carries `situationTag` |
| `shared/behavior/patternDetection.ts` (pattern building) | Puts `situationTag` in the evidence and uses the tag summary |
| `shared/behavior/patternTaxonomy.ts` | Optional `situationTag` in the evidence schema; `situationTagSummary` |
| `client/src/lib/specificSuggestion.ts` | Tag-group sentences (GUIDE-2) |

## Tests

- `shared/behavior/patternDetection.situationTag.test.ts`:
  - three differently worded "transition" entries make one repeated trigger with count 3. The example is the
    newest entry, and the summary names the tag;
  - two high-rated ones out of three make it escalating;
  - untagged entries with different wording still don't group, and untagged identical ones still do;
  - "demand" wins over "denied", and "transition" over both;
  - a "noise" tag alone doesn't group differently worded entries;
  - one tagged entry isn't a repeated trigger.
- The pipeline end to end: scenario B's three entries suggest "Show what's coming before a change".
- `client/src/lib/specificSuggestion.test.ts`: the tag-group sentences.
