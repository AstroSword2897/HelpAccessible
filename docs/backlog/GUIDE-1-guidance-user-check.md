# GUIDE-1: fixes from the caregiver walkthrough of "This week" (2026-12-24)

## Where this comes from

The owner asked for "What to do next" to be checked by using the app as a caregiver, through the screens only, and
said: "after I mark a task done it should disappear". The walkthrough ran on the test copy (:3106, main at ba77955b)
with a new account and child:

1. Six hard moments were entered through the ABC quick log form.
2. Both suggested ideas were added to the care plan.
3. "How did it go?" was answered with Helped on one item.
4. Done was pressed and confirmed on the other item.

It found four defects that this change fixes:

| # | What the caregiver saw | Cause |
|---|---|---|
| 1 | After Done and "Yes", the item stayed under "In your plan" with "Last done", also after a reload | The completion route records the completion but never changes the plan item's status, and the page only shows items whose status is `active` |
| 2 | Even with 1 fixed, the item would stay until a reload | After Done the page refetches recommendations and outcomes, but not the plan items |
| 3 | "Why we suggest this" said "one of your context tags often comes with high-intensity moments", the same sentence for every child | The card shows a fixed name for the pattern type. The engine's own sentence for this child, `The "transition" tag appears on 4 high-intensity entries (rated high or tagged as intense).`, is already in the response and isn't shown |
| 4 | "What we've seen" showed nothing about the logged moments | The detected patterns are never passed to that part |

It also found one smaller defect, fixed here because it is one attribute in one component:

| # | What happens | Fix |
|---|---|---|
| 5 | The ABC form's tag buttons show "selected" by colour only; a screen reader can't tell which tags are on | `aria-pressed` on each tag button, and the tags named as a group |

## Intended behaviour

| Situation | Result |
|---|---|
| Done, then Yes, on an item in "In your plan" | The completion is recorded as before (same cooldown, same adaptive effect, same toast). The item's status becomes `completed`, and it leaves "In your plan" right away, without a reload |
| The same Done sent twice (double tap, retry) | One completion, as before. The item stays `completed` |
| Done with a `carePlanItemId` from another child | 403, as before. Nothing changes |
| Done with a `carePlanItemId` for a different idea | 422, as before. The item stays `active` |
| Done on a suggestion card (no plan item) | As before: no plan item changes |
| After the idea's cooldown ends | The idea can be suggested again under "What to do next", because no active item holds it. Adding it again creates a new item |
| "Why we suggest this" on a card or plan item | The engine's sentence for each detected pattern that triggered the idea. If a triggering pattern isn't in the response (older data), the existing plain name is the fallback |
| "What we've seen" | Each pattern the engine detected for the child: its title and the engine's sentence. These sentences count what was logged; they don't say why it happened |
| ABC form tags | Each tag button has `aria-pressed` true or false; the tags are a group named "Context tags (optional)" |

## Governance

- **Owner authorisation:**
  - The owner asked for 1 and 2: "after I mark a task done it should disappear".
  - The owner approved 3 and 4 on 2026-12-24 as presentation only, in a separate PR with tests first, with "What
    we've seen" describing observable signals, not causes.
- **Behaviour engine:** no change to the BLM, pattern detection, mappings, selection, cooldowns or adaptive effects.
  No walled file is changed.
- **Stored data:**
  - Done now writes one existing column, `care_plan_items.status`, with the value `completed`, on the one item it
    names, and only while that item is `active`. No migration and no new column.
  - Old items keep their status. Items already marked done before this change stay in the plan until the next Done
    or a plan change.
- **What reads `status = 'active'`, and what changes for a completed item:**
  - The plan's per-idea BLM feedback (`server/behaviorPhase3.ts`) stops reading it. By the engine's existing rule
    (ADR-019: an idea not in the plan is new whatever its completions), the idea's status after Done is `new`. If it
    is suggested again after its cooldown, its card says "Suggested", not "Tried recently", and the last completion is
    still reported. The package 6 lifecycle test is updated to this rule.
  - The apply route's "in plan before" list (`server/routes/registerBehaviorRoutes.ts`) stops listing it.
  - The crisis neglect check (`server/crisisEngine.ts`, read only) no longer treats the idea as in the plan. A finished
    idea is not neglected.

  These all follow from the item no longer being in the plan.
- **Wording:** no new caregiver copy. The new lines are the engine's existing sentences.

## Responsibilities

| Unit | Change |
|---|---|
| `server/storage/types.ts` | New method `completeCarePlanItem(childId, itemId)`: sets one active item of that child to `completed` and returns it, or returns nothing |
| `server/storage/db/behavior.ts`, `server/storage/memory/behavior.ts`, `server/storage/{DatabaseStorage,MemoryStorage}.ts` | The method on Postgres (one transaction, bumps the child's behaviour data revision, like other plan writes) and in memory |
| `server/routes/registerBehaviorRoutes.ts` | The completion route calls it after recording the completion, when the request names a plan item |
| `client/src/hooks/use-behavior-phase3.ts` | After Done, also refetch the child's plan items |
| `client/src/lib/caregiverGuidance.ts` | `whyLines(triggeredByPatterns, patterns)`: the engine's sentences, with the plain-name fallback |
| `client/src/components/behavior/RecommendationCard.tsx`, `client/src/components/guidance/NextPart.tsx`, `client/src/pages/dashboard/Overview.tsx` | Pass and show those lines |
| `client/src/components/guidance/ObservedPart.tsx` | Shows the detected patterns |
| `client/src/pages/dashboard/AbcLog.tsx` | `aria-pressed` and the group name |

## Tests (written first, red before the code)

- **Route (memory storage):**
  - Done with the item's id leaves the item `completed`, and the completion names the item.
  - A second Done keeps one completion and the item `completed`.
  - The 422 case leaves the item `active`.
  - Done without an item id changes no item.
- **Postgres (system test):**
  - `completeCarePlanItem` completes only the named active item of that child.
  - It returns nothing for another child's item and leaves that item alone.
  - It bumps the revision.
- **Hook:** after Done, the plan items query is refetched.
- **Page:**
  - The card's and the plan item's "why" show the engine's sentence, not the fixed one.
  - The fallback is used when the pattern is missing.
  - "What we've seen" lists the detected pattern titles and sentences.
- **ABC form:** pressing a tag sets `aria-pressed` to true, and pressing it again sets it back to false.

## Found, not changed here (reported to the owner)

- The sidebar has no ABC log entry. It is reached only from Care guidance or one card's "Do this" link.
- Overview says "Tablet taps appear in Logs", and there is no Logs page in the sidebar.
- "What we've seen" says "Complete the learner profile to unlock personalized recommendations." while suggestions
  are shown. That sentence comes from the walled journey engine.
- "Learn & Play" and "Launch Play" show in the sidebar when the flag is unset in development.
