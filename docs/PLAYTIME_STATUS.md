# Playtime Week-1 war room — STATUS

Single source of truth for the 1-week production push. **Primary updates this file by 18:00 local every day.** If it is stale, treat the program as blocked.

| Field | Value |
|-------|--------|
| Phase | `W1 caregiver-only (illustrated held)` |
| Scope lock | Caregiver override + gated illustrated 5%→25% + RUM/rollback. Kid path dark. |
| `LAP_ILLUSTRATED_WORLD_PERCENT` | **0** (raise only via `playtime:rollout -- check 5` after human gates) |
| Legal gate | Unsigned → blocks **only** 064 / kid_preference / picker. Does **not** block caregiver-only ship. |
| Rollback authority | Eng lead `@AstroSword2897` — set percent to 0, verify in < 5 min |

## Machine vs human

| Side | Owns | Unlocks illustrated percent? |
|------|------|------------------------------|
| **Machine** | tests, routes, migrations, flags, assets, theme contracts, BLM, RUM integrity, goldens, preflight/DoD | Alone: **no** |
| **Human** | interim visual approval for Week-1 validation, device QA, VoiceOver/TalkBack, dashboard URL, ≥3 caregiver-path households | Required (with machine green) to raise percent |

Synthetic / automated validation never counts as household-beta or household rollback evidence.

AAC Shadow (I / Want / Help / More / Stop / Go) and Neutral Stop must stay hit-testable over illustrated layers. Machine tests cover pointer-events; VoiceOver/TalkBack remain human.

## Owners

| Role | Person | Non-negotiable |
|------|--------|----------------|
| War-room lead / primary eng | Branch owner | Daily STATUS by 18:00; no BLM edits |
| Eng lead / backup | `@AstroSword2897` | Legal chase, merge gate, rollback authority |
| Product | _not assigned_ | Interim visual approval for Week-1 validation (not production-art) |
| Design lead | _not assigned_ | Same interim — Train + Dino validation |
| QA | _not assigned_ | Device checklist (Day 2); VoiceOver/TalkBack |
| Legal reviewer | _not assigned_ | Kid path only; 48h ping |

## Day board

| Day | Gate | State |
|-----|------|-------|
| 0 | Prod truth + `playtime:preflight` / `--database` | machine gates shipped; live DB pending |
| 1 | Interim visual approval for Week-1 validation; RUM dashboard | pending humans |
| 2 | Device checklist; VoiceOver/TalkBack; AAC/Stop | machine a11y green; human pending |
| 3 | ≥3 caregiver-path households; household RUM; percent=5 **if** gates green | blocked on Day 1–2 humans |
| 4 | Watch/fix; theme consistency; legal ping #2 | pending |
| 5 | Percent 25 if clean else hold; asset budget; kid gate | pending |
| 6 | Hotfix freeze; runbook; BLM diff zero | machine ready |
| 7 | DoD: `W1 shipped` or `W1 caregiver-only (illustrated held)` | exit 3 until humans + VERIFIED |

## migration 063

```
migration 063:
STATUS = NOT_VERIFIED
REASON = DATABASE_URL_NOT_SET
REQUIRED_FOR = W1 release verification
```

`NOT_VERIFIED` is not a static-preflight failure. Claim verification only after a fresh `npm run playtime:preflight -- --database` prints `STATUS = VERIFIED`.

## Household caregiver-path enrollment

Caregiver-path validation: real households using resolve/override/ActivityPlay/scoring. This table does **not** prove the illustrated world.

Illustrated household beta exists only when percent > 0 **and** household-labeled RUM shows `visualVariant=illustrated`. Synthetic rows are forbidden here.

| # | Household / child ref | `childId % 100` | Caregiver override | Device | Consent recorded | Household RUM (interactive + fps) |
|---|----------------------|-----------------|--------------------|--------|------------------|-----------------------------------|
| | _none enrolled yet_ | | | | | |

`childId % 100` is server rollout assignment only — never sent in RUM.

## Commands

```bash
npm run playtime:preflight                         # static; 063 = NOT_VERIFIED
npm run playtime:preflight -- --database           # requires DATABASE_URL + psql
npm run playtime:smoke
npm run playtime:rollout -- status
npm run playtime:rollout -- check 5
npm run playtime:rollout -- check 25
npm run playtime:dod
```

## Week-1 Definition of Done

```bash
npm run playtime:dod
```

Exit 0 = `W1 shipped` (fresh VERIFIED + humans). Exit 3 = `W1 caregiver-only (illustrated held)`. Exit 1 = broken walls.

Legal unsigned does not fail caregiver-only ship.

## Rollback drill log

| Date | Who | From % | To % | Verified in | Notes |
|------|-----|--------|------|-------------|-------|
| | | | | | _no drill run yet_ |

## Open blockers

1. Interim visual approval for Week-1 validation (product + design).
2. QA device matrix + VoiceOver/TalkBack.
3. Household-labeled RUM dashboard URL + scrape proof.
4. Live `063` VERIFIED against the DB real users hit.
5. Legal unsigned — kid path stays dark; chase only.

## Runbook

[`runbooks/playtime-visual-rollback.md`](./runbooks/playtime-visual-rollback.md) — household-only rollback PromQL (`traffic_type="household"`).
