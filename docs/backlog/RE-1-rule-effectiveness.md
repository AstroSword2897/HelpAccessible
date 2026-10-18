# RE-1: rule-effectiveness report (plan 2.2)

The intended behaviour and definitions are in [docs/behavior/RULE_EFFECTIVENESS.md](../behavior/RULE_EFFECTIVENESS.md).

## Governance
- Read-only. It is never an input to the BLM, the gate, the cache or the client. The BLM's output is identical
  with the job on or off.
- It stores no child or household ids. Small cells are suppressed on every release, and access is operator-only.
- Closed weeks are written once, and corrections are new revisions.
- Flags are recorded for a clinician. No rule changes without a new `RULESET_VERSION` and a BCBA's re-signing.

## Responsibilities
| Unit | Does |
|---|---|
| `shared/behavior/ruleEffectiveness.ts` | Pure: week keys, maturity, per-item outcomes, closed-week rows, trailing windows, triggers, small-cell suppression |
| `migrations/080_rule_effectiveness.sql` | `rule_effectiveness_weekly`, `rule_effectiveness_flags`; `ruleset_version` on care-plan items and outcome snapshots |
| Storage `listRuleEffectivenessInputs`, `recordRuleEffectiveness`, `listRuleEffectivenessWeeks`, `listRuleEffectivenessFlags` | Uncapped input read; insert-only writes under a transaction advisory lock; latest-revision reads |
| `server/behavior/ruleEffectivenessJob.ts` | Daily: load inputs, compute closed weeks and flags, record what is new |
| `server/routes/registerRuleEffectivenessRoutes.ts` | Operator-token route |
| `scripts/rule-effectiveness-report.ts` | The clinician's markdown report |
| Care-plan apply | Stamps `ruleset_version` on items and the snapshot |
