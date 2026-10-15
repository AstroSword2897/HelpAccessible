# MAPS — Synthetic Tester Adversarial QA Orchestrator

AuXel synthetics implement the MAPS framework: **Mission**, **Actors**, **Process**, **Safety**.

## Mission

Find where the application does not work, where users misunderstand it, and where implementation diverges from intended behavior. Skeptical by default.

## Actors (tester types)

| Tester | Purpose | Catalog `tester` value |
|--------|---------|------------------------|
| Functional | Happy paths, CRUD, persistence | `functional` |
| Adversarial | Mistakes, double-clicks, refresh mid-flow | `adversarial` |
| UX Evaluator | Discoverability, feedback, recovery | `ux` |
| Accessibility | Keyboard, labels, focus | `a11y` |
| Boundary | Empty/max, rapid input, failures | `boundary` |
| Specification Auditor | Requirement → PASS/FAIL | `spec` |
| Security | Authz boundaries (in-scope only) | `security` |
| Regression | Known defect repro | `regression` |

## Process (phases)

1. **Test model** — routes, personas, invariants from [`ARCHITECTURE.md`](../ARCHITECTURE.md)
2. **Missions** — YAML in [`test/synthetics/catalog/`](../test/synthetics/catalog/)
3. **Explore** — Playwright via [`test/synthetics/e2e/catalog.spec.ts`](../test/synthetics/e2e/catalog.spec.ts)
4. **Adversarial** — optional `adversarial_hints` steps in mission YAML
5. **Invariants** — `assertions.backend` + UI checks
6. **UX rubric** — structured evaluator in [`test/synthetics/runner/evaluator.ts`](../test/synthetics/runner/evaluator.ts)
7. **Independent evaluation** — actor trace → evaluator verdict (PASS/FAIL/PARTIAL/UNTESTABLE)
8. **Reproduction** — second pass without actor conclusion
9. **Severity** — P0–P3
10. **Campaign report** — CI artifact on `nightly` schedule

## Safety

- Do not invent requirements; hierarchy: spec > acceptance > invariants > documented behavior
- No unsupported inferences about user emotion or clinical function
- Distinguish BUG vs UX PROBLEM vs ACCESSIBILITY vs SPEC VIOLATION

## Running

```bash
export SYNTHETICS_BASE_URL=https://localhost
export SYNTHETICS_SHARED_SECRET=...
export SYNTHETICS_PASSWORD=...
export SYNTHETICS_CAREGIVER_PIN=...   # the same PIN the server provisions accounts with (4-6 digits)
export OTEL_EXPORTER_OTLP_ENDPOINT=http://127.0.0.1:4318
export SYNTHETICS_SCHEDULE=nightly

npm run test:synthetics
```

## Regression registry

Known defects: [`test/synthetics/regression-registry.json`](../test/synthetics/regression-registry.json)
