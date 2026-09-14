# Adaptive L1–3 inventory (AUX-124 / P6)

Engineer-owned inventory. Evidence: `shared/adaptive/l123Inventory.ts` + `.test.ts`.

| Level | choiceLimitCap | presentationPacePreset source | Talk/communicate |
|-------|----------------|-------------------------------|------------------|
| 1 | 4 (`clampChoiceLimit(5 - 1)`) | `complexitySource / 3` | Always available (`communicationAlwaysAvailable`) |
| 2 | 3 | same | Always available |
| 3 | 2 | same | Always available |

**Degraded:** `MINIMAL_OVERLOAD` landscape — communicate remains in `allowedActions`; `communicationAlwaysAvailable === true`.

**Gaps:** none as of eng verify (vitest). Intentional: pace preset is continuous, not a named enum per level.
