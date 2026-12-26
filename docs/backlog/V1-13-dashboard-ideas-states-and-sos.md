# V1-13: the ideas section always says what is happening; the dashboard SOS button goes

Owner request, 2026-12-22: "recommendations are not there … the app is not actually making any suggestions" and
"get rid of the sos button in the dashboard".

## What was found (read-only, on a copy of the :3000 database)
- The engine works:
  - At 15:33 it served three ideas for the child, and the page loaded them.
  - The caregiver pressed "Done" on all three: calm break, check noise and light, praise Talk use.
  - Each one then rests under its cooldown: 24 h, 24 h and 48 h.
  - The two patterns found this week (steady Talk use and calm-break requests) map only to those three ideas, so
    nothing else was left to suggest.
- **The page did not explain this clearly:**
  - "What to do next" said "3 ideas are resting for now: they were tried recently, or aren't a good fit at the
    moment". It didn't say these were the ideas just marked done, or when they come back.
  - While the ideas were loading, or when the request failed, "What to do next" had a heading and an empty body.
  - The ABC Log showed nothing at all unless there was an idea to list.

## Intended behaviour
"What to do next" on Overview and "Recommended next steps" on the ABC Log always show exactly one of these states.
No state is ever an empty box, and no state shows an internal id or pattern code.

| State | When | What the caregiver sees |
|---|---|---|
| Loading | The request hasn't answered yet | "Checking for new ideas…" (a status line) |
| Failed | The request failed | "We couldn't load ideas right now. Your plan and your logs are safe." plus a "Try again" button that repeats the request |
| Awaiting review | Ideas exist, but none has a clinical sign-off yet | The existing sentence (unchanged) |
| Available | At least one idea passes the gate and isn't already in the plan | The ideas, as today |
| All in the plan | Every idea shown is already in the plan | The existing sentence (unchanged) |
| Resting | No idea to list, and one or more are resting | The existing "nothing new" sentence, plus a line per resting idea (below) |
| Patterns, nothing to suggest | Patterns found, no idea eligible and none resting | The existing sentence (unchanged) |
| No observations | No patterns found | The existing sentence (unchanged) |

**Lines for resting ideas:**
- **Named:** a resting idea is named only if its reason is the cooldown **and** the caregiver has a recorded "Done"
  for it, so it has already been in front of them. The line reads: "<title>: you marked this done. It can be
  suggested again from <weekday, day month, time>."
- **Counted only:** any other resting idea (a contraindication, an idea on hold because of another pattern, or a
  cooldown without a recorded completion). If an idea has several entries and any of them isn't a cooldown, it is
  counted once.
  - With named ideas above it, the line reads "One more idea is resting for now." or "<n> more ideas are resting for
    now."
  - On its own, it keeps today's sentence: "One idea is resting for now: it was tried recently, or it isn't a good fit
    at the moment."
  - Its title is never shown, because the safety gate only decides on the ideas being offered, not on the resting
    ones.
- **Titles** come from the static catalog (`INTERVENTION_CATALOG`). If an id isn't in the catalog, the idea is
  counted, not named.
- **The cooldown's "until" time** comes from the server. If it is missing or invalid, the line leaves out the "from"
  clause.

**The ABC Log** shows the same loading, failed, empty and resting text, under a "Suggestions" heading.
- "Recommended next steps" stays the heading for listed ideas only, so a refused, unsigned idea still leaves no such
  heading (the SIGN-2 test is unchanged).
- It has no completion list, so its resting ideas are always counted only.

**The dashboard no longer waits for the ideas** before it renders. Before, a slow ideas request held up the whole
page, and a failed one left "What to do next" empty.

## Dashboard SOS button: removed
- **Removed from the Overview:** the "Optional note for SOS" field and the "SOS — need help now" button. The
  `CrisisBanner` stays.
- **What this changes:**
  - A caregiver can no longer raise a crisis alert from the dashboard.
  - The child's safety tile on the tablet and the engine's own crisis alerts are unchanged.
  - **SOS is removed completely (owner, 2026-12-24: "get rid of the SOS feature completely … with minimal code
    changes").** `POST /api/crisis/sos` is gone and answers 404 like any unknown API path. The client hook
    `useTriggerSos`, the request schema `sosBodySchema`, the SOS toast copy `crisisSosToastCopy` and the "send an
    SOS" line on Account go with it.
  - **Kept, so nothing stored breaks:** the `caregiver_sos` trigger type in the walled `crisisEngine.ts` and its
    banner title and description. Alerts raised by SOS before this change still display and can be acknowledged
    and resolved. No migration.
  - **The child's "Not safe" tile is not SOS** and still raises the child alert (`POST /api/crisis/child-signal`).
- **No synthetic journey or end-to-end test pressed the button** (checked by search).
- **Docs updated:** `docs/BEHAVIORAL_LEARNING.md` (the Overview row) and `docs/crisis/CRISIS_BANNER_V1.md` (a note
  that the route has no dashboard button).

## Governance
- No walled file changes:
  - `interventionRules.ts`, `shared/behavior/engine/*`, `crisisEngine.ts` and `adaptiveEngine.ts` are untouched;
  - the gate (`server/behaviorGate.ts`) and the API response shape are unchanged.
- This is client-only. Gate decisions stay on the server, and the client never adds an idea the server didn't list.
  "Add to care plan" still adopts only the listed ideas, and the apply route still runs the gate.
- Cooldown times are unchanged. Ideas aren't generated from lesson completions, which are a separate question (see
  the investigation report).

## Responsibilities
- **`client/src/lib/ideasState.ts` (new, pure):**
  - `ideasViewState(...)` chooses the state from the query status and the data.
  - `restingLines(suppressed, lastCompletedById)` builds the plain-language resting lines.
- **`client/src/components/guidance/IdeasStateNote.tsx` (new):** renders the loading, failed and empty states, with
  the resting lines and the "Try again" button.
- **`NextPart.tsx`:** takes the resting lines instead of a bare count, and lists the ideas as before.
- **`Overview.tsx`:**
  - passes `isLoading`, `isError` and `refetch` through;
  - drops the SOS field and button and their imports.
- **`AbcLog.tsx`:** always renders "Recommended next steps", using `IdeasStateNote` when there's nothing to list.

## Tests (written red first)
- **`ideasState` unit tests:**
  - every state in the table, chosen from its own inputs;
  - a cooldown with a completion is named with its date;
  - a cooldown without a completion is counted;
  - a contraindication is counted and never named, even when a completion exists;
  - an unknown id is counted;
  - an invalid "until" leaves out the date;
  - no line contains an id or the server's `detail` text.
- **Overview:**
  - loading shows "Checking for new ideas…";
  - a 500 shows the failed text, and "Try again" calls the endpoint again;
  - three resting ideas marked done are named with their dates;
  - no SOS field or button is present;
- **Crisis routes:** the child-signal route is unchanged; a stored `caregiver_sos` alert still lists, with its title.
  (No test calls the removed SOS path: the owner asked for the 404 test to go, 2026-12-24.)
  - the crisis banner is still rendered.
- **ABC Log:** loading, failed, empty and resting text; ideas listed as before.
- **Mutation checks** on `ideasState.ts`: the contraindication rule, the completion requirement, and the state order.
