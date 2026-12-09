# SIGN-1: families see only suggestions a BCBA has signed (plan 2.1, A-12)

**Status:** built and tested. Nothing is signed yet, so production shows no suggestions until a BCBA signs (plan 2.1b),
unless the owner switch below is on.

## The rule
- **What is signed:** each sign-off covers one rule, meaning one pattern → intervention pair (rule id
  `${patternId}→${interventionId}`). It covers one rule-set version (`RULESET_VERSION`), at strength Strong or
  Moderate. A new rule-set version must be signed again.
- **In production** (`AUXEL_ENV=production`, or `NODE_ENV=production` when `AUXEL_ENV` is unset):
  - an unsigned pair is refused with reason `unsigned_rule`;
  - parents never see it, and "Add to care plan" skips it;
  - if every suggestion is refused, Overview says: "Suggestions will appear here once our clinical team has reviewed
    them. You can still log moments and use your care plan."
- **Everywhere else** (development, test, staging): an unsigned pair still shows, labelled "Not yet checked by a
  behavior specialist", so the system can be tested.
- **What the gate changes:** only which suggestions are shown. The BLM's choice of suggestions, their order and their
  rule ids never change.
- **A broken sign-off file:** a malformed `release/blm-signoffs.json` is logged (`blm_signoffs_invalid`) and counts
  nothing as signed. It never stops the server, so Talk keeps working.

## Owner switch: show unsigned suggestions in production (2026-12-08)
**Owner decision, 2026-12-08:** for now, production may show suggestions before a BCBA signs them.

**How:** setting `BLM_SHOW_UNSIGNED_IN_PRODUCTION=1` on the server makes production treat unsigned pairs the way
staging does.
- Each one shows with the label "Not yet checked by a behavior specialist".
- Parents can add it to the care plan and mark it done.
- The care plan records which rule it came from.

**What stays the same:**
- Only the value `1` turns it on (surrounding spaces are ignored). Unset, empty, `true`, `yes` or anything else leaves the gate enforcing, so a
  typo fails closed.
- Signed pairs and `release/blm-signoffs.json` are unchanged. The switch signs nothing, and
  `npm run check:blm-evidence` still reports every unsigned pair.
- Every other refusal (safety, halt, opt-out, `feature_off`) still applies.
- Outside production the switch changes nothing: unsigned pairs are already labelled there.

**Seeing that it's on:** the server logs `blm_signoff_override` (warning) the first time it decides with the switch on.

**Turning it off:** unset the variable and restart. Unsigned pairs are refused again at once, for display and for
"Add to care plan". Items already in a care plan stay there, each with its `sourceRuleId`, so they can be found and
reviewed.

## Who controls it
- **The record:** `release/blm-signoffs.json` is what the gate enforces. Only the owner may change it (CODEOWNERS), and
  only a person writes `signedBy`.
- **The cross-check:** `npm run check:blm-evidence` compares the record with `docs/behavior-evidence-map.md`. For the
  current rule-set version it fails when:
  - a signed pair is not a live rule;
  - a signed pair's map row is unsigned;
  - the strengths disagree;
  - a signed map row's live pair is missing from the record.

  It's a release check, not a pull-request check. It fails today (20 problems) because nothing is signed.

## Revoking a pair (D-11)
**How:** delete the pair's entry from `release/blm-signoffs.json` in a reviewed commit. The file's git history records
who signed and who revoked.

**Why there's no "revoked" field:** before D-11, a field such as `"revoked": true` was silently dropped and the pair
stayed signed. Entries are now strict, so any unknown field makes the whole file invalid, and then nothing counts as
signed. A mistaken edit can only switch suggestions off, never on.

## SIGN-2: the ABC Log never shows a refused suggestion
**The problem:**
- **Overview:** it hid refused suggestions, as it should.
- **The ABC Log:** it showed the first three unfiltered, with raw pattern ids ("Rule trace: A_B_HIGH_CORRELATION").
  So every family that logged a moment saw suggestions no BCBA had reviewed. That's the exact thing A-12 forbids.
  (Applying them was still blocked on the server.)

**The fix:**
- Both pages use one rule, `visibleRecommendations` in `client/src/lib/recommendationDisclosure.ts`. It hides refused
  items whose reason is `unsigned_rule` or `feature_off`.
- The ABC Log shows only those, and nothing when none are left. Overview shows the empty states.

**Plain words (owner decision, 2026-10-27):**
- **Reasons:** each suggestion says why as "Why we suggest this: <plain pattern name>", for example "the same thing
  often happens right before a hard moment". These names come from `PATTERN_PLAIN_NAMES` in
  `shared/behavior/patternTaxonomy.ts`.
- **Detected patterns:** the list shows the plain name and the summary. It never shows the pattern id or the clinical
  label.

## A-13: no suggestion a parent can't follow
The BLM picks "Finish one short Learn lesson" for high prompt dependency. With Learn & Play off in V1, a parent can't
do it. So the gate refuses it with reason `feature_off` while Learn & Play is off, and no page shows it.

## Who does what
| Unit | Does |
|---|---|
| `server/behavior/signedPairs.ts` | Loads and checks the record; `signedRuleIds`, `signoffEnforced` (with the owner switch), `withSignoff` |
| `server/behavior/featureAvailability.ts` | Refuses an intervention whose feature is off in this release (A-13) |
| `server/behaviorGate.ts` | Evaluates the rule, then the sign-off, then feature availability; one decision for display, apply and the log |
| `client/src/lib/recommendationDisclosure.ts` | What a parent may see; whether everything is awaiting review |
| `client/src/components/behavior/RecommendationCard.tsx` | The "not yet checked" label outside production |
| `scripts/check-blm-evidence.ts` | Checks the record against the evidence map |

"Add to care plan" builds its items on the server from the BLM output (`carePlanPatch.ts`), using the same rule ids as
the gate. A client can't add an unsigned pair.

## How we know it works
- **`client/src/pages/dashboard/AbcLog.test.tsx`:**
  - a refused suggestion leaves no "Recommended next steps" and none of its text;
  - an eligible one is shown with its plain reason and without ids;
  - detected patterns show plain names only.
- **`client/src/components/behavior/RecommendationCard.test.tsx`:**
  - `unsigned_rule` and `feature_off` refusals are hidden, and other items stay;
  - the "not yet checked" label appears only outside production.
- **`server/behavior/signedPairs.test.ts`:** "an unknown field fails closed", in three spellings.
- **Mutation checks:** dropping the ABC Log filter fails its test, and removing `.strict()` fails all three
  unknown-field tests.
