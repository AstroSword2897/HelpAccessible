# DONE-2: after Done, the rest the caregiver is told is the rest the engine applies (owner, 2026-12-25)

## What was wrong

Found in a caregiver walkthrough on the isolated :3106 copy. The caregiver marked "Show what's coming before a change"
done at 12:00 AM on Fri, Dec 25:

- the toast said "We won't suggest this again until Sat, Dec 26";
- "What to do next" said "It can be suggested again from Fri, Dec 25, 12:00 PM".

The page was right. The engine rests an idea per rule: each active pattern's rule for that idea has its own cooldown,
and the idea can come back as soon as one of them has ended (`shared/behavior/interventionRules.ts`). Here the only
active rule was `A_B_HIGH_CORRELATION_ESCALATING→PRE_TRANSITION_VISUAL_SCHEDULE`, 12 hours.

The Done route (`POST /api/behavior/interventions/complete`) instead took the **longest cooldown of every rule that
could ever suggest the idea**, active or not (24 hours, from `A_B_HIGH_CORRELATION`). It used that figure twice:

1. for `cooldownExpiresAt`, the date in the toast;
2. as the double-Done window: a second Done inside it counts as the same completion. So when the idea came back after
   12 hours and the caregiver did it again, the next Done would have said "Already marked done" and recorded nothing.

## Intended behaviour

| Situation | Rest used for the toast date and the double-Done window |
|---|---|
| The idea is being suggested now | The shortest cooldown among the rules suggesting it now (the moment the engine can suggest it again) |
| The idea is not being suggested now (for example an older plan item), or the suggestions can't be loaded | As before: the longest cooldown of any rule for that idea |

- The toast's date then equals the page's "can be suggested again from" date.
- A Done after the idea comes back is a new completion.
- The minimum double-Done window (`DOUBLE_DONE_WINDOW_MS`) still applies.

## Governance

- No change to the engine, its cooldowns, the gate, stored data or the API shape. Only the Done route's choice of
  rest changes, to match the engine.
- Loading the suggestions in the Done route is the same load the page does right after Done; it is cached by the
  pipeline cache. If it fails, the route falls back to the old rest and logs the failure.

## Responsibilities

| Unit | Change |
|---|---|
| `server/routes/registerBehaviorRoutes.ts` | Before recording a Done, read which rules suggest the idea now and use their shortest cooldown |

## Tests

`server/routes/registerBehaviorRoutes.complete.test.ts`:
- with only the 12-hour rule active, `cooldownExpiresAt` is 12 hours after the Done, and equals the `until` the
  suggestions then report for that idea;
- when two active rules suggest the idea (6 h and 12 h), it rests for the shorter one;
- a Done 13 hours after the first one (the idea is back) is a new completion;
- if the suggestions can't be loaded, the Done is still recorded, with the longest cooldown;
- an idea no active pattern suggests still rests for the longest cooldown.

Mutation checks (each caught): shortest replaced by longest; the active lookup removed; one hour added to the rest;
the load failure re-thrown instead of falling back.
