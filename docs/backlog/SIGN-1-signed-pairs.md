# SIGN-1: BCBA sign-off of suggestions (plan 2.1, A-12)

**Status (owner decision, 2026-12-24):** for now, suggestions do **not** need a BCBA signature anywhere, production
included. An unsigned suggestion is shown and can be added to the care plan, labelled "Not yet checked by a behavior
specialist". Sign-off is required again only when the owner sets `BLM_REQUIRE_SIGNOFF=1` (see below).

## The rule
- **What is signed:** each sign-off covers one rule, meaning one pattern → intervention pair (rule id
  `${patternId}→${interventionId}`). It covers one rule-set version (`RULESET_VERSION`), at strength Strong or
  Moderate. A new rule-set version must be signed again.
- **By default (every environment, production included):** an unsigned pair still shows, labelled "Not yet checked by
  a behavior specialist". Parents can add it to the care plan and mark it done; the care plan records its rule id.
- **With `BLM_REQUIRE_SIGNOFF=1`, in production** (`AUXEL_ENV=production`, or `NODE_ENV=production` when `AUXEL_ENV`
  is unset, or an unknown `AUXEL_ENV` value):
  - an unsigned pair is refused with reason `unsigned_rule`;
  - parents never see it, and "Add to care plan" skips it;
  - if every suggestion is refused, Overview says that no reviewed suggestions are available yet.

  Outside production the switch changes nothing: unsigned pairs stay labelled. Only the value `1` turns it on.
- **What the gate changes:** only which suggestions are shown. The BLM's choice of suggestions, their order and their
  rule ids never change.
- **A broken sign-off file:** a malformed `release/blm-signoffs.json` is logged (`blm_signoffs_invalid`) and counts
  nothing as signed. It never stops the server, so Talk keeps working.

## History of the switch
- 2026-12-08: production refused unsigned pairs unless `BLM_SHOW_UNSIGNED_IN_PRODUCTION=1`.
- 2026-12-24 (owner): sign-off is not needed for now. The default is now "shown, labelled" everywhere;
  `BLM_SHOW_UNSIGNED_IN_PRODUCTION` is removed, and `BLM_REQUIRE_SIGNOFF=1` turns enforcement back on.

**What stays the same:**
- Signed pairs and `release/blm-signoffs.json` are unchanged. Nothing is signed by this change, and
  `npm run check:blm-evidence` still reports every unsigned pair.
- Every other refusal (safety, halt, opt-out, contraindication, `feature_off`) still applies.
- The label tells parents a suggestion hasn't been checked by a behavior specialist.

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
| `server/behavior/signedPairs.ts` | Loads and checks the record; `signedRuleIds`, `signoffEnforced` (only with `BLM_REQUIRE_SIGNOFF=1`, and only in production), `withSignoff` |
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
