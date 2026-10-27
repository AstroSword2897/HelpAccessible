# Adaptive L1–3 inventory (AUX-124 / P6)

Engineer-owned inventory. Evidence: `shared/adaptive/l123Inventory.ts` + `.test.ts`.

| Support level | Help provided | Recommended complexity | Talk layout | Learn choices | Pace preset |
|---------------|---------------|------------------------|-------------|---------------|-------------|
| 1 | Low | 3 | Compact, standard targets | 4 | `1` |
| 2 | Moderate | 2 | Comfortable, larger targets | 3 | `2 / 3` |
| 3 | High | 1 | Spacious, largest targets and instruction | 2 | `1 / 3` |

Assessment support and learning complexity use opposite directions. A child at
support Level 3 receives the simplest learning presentation, fewer simultaneous
answers, and a slower pace. Learn applies the UI contract's choice limit while
always retaining the expected answer. Talk/AAC vocabulary is intentionally not
truncated by this limit. Talk adapts by changing layout density and target size,
not by removing words, boards, safety actions, or communication options.

The saved assessment level is a baseline, not a permanent preset. The live UI
contract can raise or fade assistance by one level using communication success,
session load, single-focus state, transition gating, and policy-selected
interaction density. Assistance fades only when communication success, session
load, and stability all show readiness and no focus or transition safeguards are
active. Increased assistance adds step-by-step Talk guidance,
larger targets, and fewer tiles per row; sustained success and low demand fade
those supports. These changes take effect after adaptive events update the
contract, while all communication vocabulary remains available.

**Degraded:** `MINIMAL_OVERLOAD` landscape — communicate remains in `allowedActions`; `communicationAlwaysAvailable === true`.

The pace preset remains continuous rather than becoming a separate named enum.
