# SIGN-1: only BCBA-signed rules are switched on (plan 2.1, A-12)

## Intended behaviour
- A sign-off is per BLM pattern→intervention pair (the rule id `${patternId}→${interventionId}`), for one
  `RULESET_VERSION`, at strength Strong or Moderate. A new rule-set version needs re-signing.
- **Production** (`AUXEL_ENV=production`, or `NODE_ENV=production` when `AUXEL_ENV` is unset): an unsigned pair is
  refused by the gate with reason `unsigned_rule`. It is not shown to parents and care-plan apply skips it as
  `gate_refused`. When every suggestion is refused this way, Overview says: "Suggestions will appear here once our
  clinical team has reviewed them. You can still log moments and use your care plan."
- **Development, test, staging:** an unsigned pair stays eligible with reason `unsigned_rule`; its card carries the
  chip "Draft rule: not reviewed for families yet", so the pipeline stays testable.
- The BLM's selection, order and rule ids never change. Only the gate decision does.
- A malformed `release/blm-signoffs.json` is logged (`blm_signoffs_invalid`) and counts nothing as signed. It never
  stops the server, so Talk is unaffected.

## Governance
- `release/blm-signoffs.json` is the source of truth the gate enforces. It is owner-only (CODEOWNERS), and only a
  person writes `signedBy`.
- `docs/behavior-evidence-map.md` is checked against it, never parsed for it. `npm run check:blm-evidence` fails
  when, for the current rule-set version:
  - a signed pair is not a live rule;
  - a signed pair's map row is unsigned;
  - a signed pair's strength differs from the map's;
  - a signed map row has a live pair missing from the record.
- It is a release check, not a PR check: it fails today because nothing is signed yet.
- A sign-off is retired by removing its entry (plan 2.2c). The gate then refuses the pair.

## Responsibilities
| Unit | Does |
|---|---|
| `server/behavior/signedPairs.ts` | Loads and validates the record; `signedRuleIds`, `signoffEnforced`, `withSignoff` |
| `server/behavior/featureAvailability.ts` | `withFeatureAvailable`: refuses an intervention whose feature is off in this release (A-13) |
| `server/behaviorGate.ts` | `gateDecisionFor`: evaluate, then sign-off, then feature availability. Used for display, apply and the commit log |
| `client/src/pages/dashboard/Overview.tsx` | Hides suggestions refused as `unsigned_rule` or `feature_off`; shows the awaiting-review state |
| `client/src/components/behavior/RecommendationCard.tsx` | The draft chip outside production |
| `scripts/check-blm-evidence.ts` | Checks the record against the evidence map |

## Defect sweep (2026-10-17)
- **Found and fixed (A-13).** The BLM selects `START_SHORT_LEARN_LESSON` ("Start Learn and finish one short practice
  round") for high prompt dependency. With Learn & Play off in V1, a parent was given an idea they could not follow.
  The gate now refuses it with reason `feature_off` while Learn & Play is off, and Overview hides it.
- **Checked, holds.** Care-plan apply builds its items on the server from the BLM output (`carePlanPatch.ts`), with
  the same rule-id derivation the gate uses, so a client cannot apply an unsigned pair.
- **Consequence.** With nothing signed, V1 production shows no BLM suggestions until a BCBA signs (plan 2.1b).
