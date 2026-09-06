# Assessment psychometrics — acceptance criteria

**Status:** engineering defaults only — **needs reviewer ratification** before any production GATE_VERDICT=VERIFIED.

These thresholds live in `shared/assessment/psychometrics/cat/acceptance.ts` as `ENGINEERING_DEFAULT_ACCEPTANCE`. They are **not** clinical or operational sign-off.

## CAT simulation (engineering defaults)

| Metric | Default threshold | Notes |
|--------|-------------------|-------|
| RMSE (θ̂ vs true θ) | < 0.5 | Synthetic bank only |
| Absolute bias | < 0.2 | |
| Mean items administered | ≤ 30 | Efficiency claim |
| Corr(θ̂, true θ) | ≥ 0.85 | |
| SE-stop rate | ≥ 0.8 | SE ≤ 0.35 after min items |

## Hard refuse

- **Any provisional item** in the active bank → ship verdict refused (`shipAllowed=false`), regardless of metrics.
- Real-bank CAT efficiency remains **NOT_VERIFIED** until operators run sims on calibrated items.

## Shadow / fixed-form

- Estimator unit tests: determinism, monotonic raw→θ, SE shrinks with n, extremes finite.
- Live shadow vs deterministic agreement cycles → **NOT_VERIFIED** until reported.

## Phase 4 validation

- Cronbach α, test–retest, concurrent validity: require external datasets (no benchmark CSV in repo).
- Report cells stay `NOT_MEASURED` until measured.

## Ratification

Reviewer must replace this document’s engineering defaults with signed thresholds and update `docs/assessment/GATE_VERDICT.json` via `scripts/assessment-gate.sh` only when STATUS/report contain no `NOT_*` blockers and an explicit human sign-off is present.
