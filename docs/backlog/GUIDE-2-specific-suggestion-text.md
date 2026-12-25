# GUIDE-2: each suggestion says what was logged for this child (owner, 2026-12-25)

## What was wrong

Owner: "we want to see actual proper feedback for something from AuXel not just the default ones".

Each idea in "What to do next" (Overview) and "Recommended next steps" (ABC Log) showed the same fixed sentence from
`shared/behavior/interventionCatalog.ts` for every child. For example, for any child the schedule idea read
"Before a change you know is coming, show a picture schedule, a first-then card, or a countdown." That was true
even when the caregiver had logged the same trigger three times. The engine already knows what it saw (the
logged trigger, the behavior, the tag and the counts), but none of that reached the advice.

## Intended behaviour

Each idea's sentence is built from the evidence of the pattern that suggested it, with the child's name. The
advice is the same as the catalog's, and only the logged facts are added. Example, for three entries "Told it was
time to turn off the iPad" → "Screamed and threw the iPad":

> You logged "Told it was time to turn off the iPad" before "Screamed and threw the iPad" 3 times in the last 28
> days. Next time, before "Told it was time to turn off the iPad", show Alex what comes next: a picture schedule, a
> first-then card, or a countdown.

| Idea | Pattern it uses | Facts used |
|---|---|---|
| Show what's coming before a change | Same trigger before a hard moment (plain or escalating) | trigger, behavior, count, days |
| Practice asking for a break before hard moments | Same trigger before a hard moment | trigger, behavior, count, days |
| Set up a quiet spot | Same trigger before a hard moment, escalating; or little Talk after hard moments | trigger, behavior, count; or hard moments without Talk in the next day |
| Offer the calm break on the tablet | Calm break asked for often; more moments rated high; or little Talk after hard moments | requests and days; high and total entries; or hard moments without Talk |
| Log the next hard moment, with tags | A tag on many high-rated moments; or more moments rated high | tag and count; or high and total |
| Check noise, light, and what's being asked | A tag on many high-rated moments; or calm break asked for often | tag and count; or requests |
| Show fewer choices on the tablet for now | More moments rated high | high and total entries |
| Practice Talk phrases on the tablet | Little Talk after hard moments | hard moments without Talk in the next day |
| Praise Talk use | Steady Talk use; or fewer moments rated high | uses per day; or high and total |

Rules:

- **The first pattern in the engine's trace that has a sentence is used.** That is the pattern the engine ranked
  the idea by.
- **Fallbacks:**
  - with no matching pattern, or missing facts, the catalog sentence shows as before;
  - with no child name, "your child" is used.
- **Wording:**
  - the logged words are quoted as the caregiver wrote them, cut to 80 characters;
  - counts read "1 time" and "2 times";
  - nothing is claimed that the measurement doesn't show. For example, little Talk after hard moments says "the
    tablet shows no Talk use in the next day", never "didn't recover". Calm-break openings say "the calm break was
    opened on Cal's tablet", never "Cal asked for": the count doesn't record who opened it.
- **Nothing else changes:** the title, the goal, "Why we suggest this", the sources box, the order and the safety
  gate stay the same.

## Governance

- Presentation only, in the client. No change to the engine, the catalog, stored data or the API.
- The words a caregiver typed are shown back to the same signed-in caregiver for their own child, as React text
  (escaped), as the ABC Log already does.
- Not walled: no change to `shared/behavior/engine/*` or `interventionRules.ts`.

## Responsibilities

| Unit | Change |
|---|---|
| `client/src/lib/specificSuggestion.ts` (new) | `specificAction(rec, patterns, childName)`: the sentence, or null |
| `client/src/components/behavior/RecommendationCard.tsx` | Optional `action` prop shown in place of the catalog sentence |
| `client/src/components/guidance/NextPart.tsx` | Optional `actionFor(rec)`, passed to each card |
| `client/src/pages/dashboard/Overview.tsx`, `AbcLog.tsx` | Pass the patterns and the child's name |

## Tests

- `client/src/lib/specificSuggestion.test.ts`: one sentence per idea and pattern above, with the logged words and
  counts. Also:
  - the trace order decides which pattern is used;
  - missing evidence gives null;
  - "your child" when there is no name;
  - "1 time" vs "2 times";
  - long words are cut at 80 characters.
- `RecommendationCard.test.tsx`: the `action` sentence replaces the catalog sentence; without it the catalog
  sentence shows.
- Overview and ABC Log: with a logged trigger pattern, the card shows the logged trigger and the child's name.

Mutation checks (each caught): the card ignores the sentence; Overview or ABC Log not wired; the trace order
reversed; always "times"; no cut at 80; no "your child" fallback; missing recovery, severity or tag facts not
checked; the sensory sentence drops the tag.
