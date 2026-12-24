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

### Two modes: Learn & Play off (as V1 ships) and on

Run the catalog twice against a throwaway server and database: once with `ENABLE_LEARN_AND_PLAY=0 VITE_ENABLE_LEARN_AND_PLAY=0`, once with both `1`. The server needs `SYNTHETICS_ENABLED=1`, `SYNTHETICS_SHARED_SECRET` and `SYNTHETICS_CAREGIVER_PIN`; the client side needs the base URL, the secret, the password and the same PIN (above).

- With Learn & Play **off**, the Playtime-only journeys (`learn_and_play`, `play_comm`, `tablet_playtime`) cannot run: the Playtime tab is hidden. Their steps throw `UNTESTABLE:`, which the runner reports as **blocked**, not passed. `release.v1_exclusions` is the one that must pass here: it checks the APIs answer 404 `FEATURE_DISABLED`, the deep link shows the unavailable page, the tablet has no Playtime tab, and a Talk tap is still saved.
- With it **on**, `release.v1_exclusions` is blocked (it cannot check exclusion), and the Playtime journeys run.
- Talk journeys (`tablet_talk`, `tablet_talk_offline`, `tablet_talk_support_words`, `screen_time`) must pass in both modes. The offline journey counts taps queued on the device across every child's queue (`auxel_tablet_event_queue_v2:<childId>`).

### Against a production build with nothing signed (2026-12-07)

While `release/blm-signoffs.json` is empty, production refuses every suggestion as `unsigned_rule`. The dashboard shows
"No reviewed suggestions are available yet" with no **Add to care plan** or **Done** button, which is correct. The
steps that need one of those buttons (`add_to_care_plan`, `mark_first_suggestion_done`) then throw `UNTESTABLE:`, so
`care_plan_apply`, `intervention_complete`, `feedback_lifecycle`, `ask_therapist` and `vertical_slice` report
**blocked**, not failed. They use the rule the dashboard uses (`isAwaitingClinicalReview` in
`client/src/lib/recommendationDisclosure.ts`), so they are blocked only when nothing is visible *because* nothing is
signed. A refusal for any other reason, or a visible suggestion with no button, still fails. Once a BCBA signs pairs,
these journeys run again.

The backend check `behavior_recommendations_ok` accepts exactly the engine's warning codes (`PIPELINE_WARNING_CODES`
in `shared/behavior/engine/warningCodes.ts`), so a code added there is accepted without a second list to update. Its
own list had stayed at three codes after three more were added (2026-11-16) and failed on `NO_INTERVENTION_OBSERVATIONS`.

### Local run checklist (2026-11-25)

What stopped local runs, and the fix for each (none weakens a check):

| Symptom | Cause | Fix |
|---|---|---|
| `OTEL_EXPORTER_OTLP_ENDPOINT is required` before any journey | The runner requires it, so CI can never skip silently | Set it; with no collector listening, failed exports are logged and the run goes on |
| Server exits: `TELEMETRY_HASH_SECRET (or SESSION_SECRET) is required outside development/test` | `AUXEL_ENV=local` is not development, so child pseudonyms need a real key | Give the throwaway server its own random `TELEMETRY_HASH_SECRET` (48+ hex) |
| `reset_password` blocked: no verification-code source | No local mailbox | Run `npx tsx test/synthetics/support/smtpSink.ts --port 2525 --dir <dir>`; set `SMTP_URL=smtp://127.0.0.1:2525` and `SYNTHETICS_OTP_SOURCE=smtp-sink:<dir>`. **Blank `MAILGUN_API_KEY`/`MAILGUN_DOMAIN`**: Mailgun takes precedence over SMTP, so with it set, codes go to the real provider |
| `staging /ready 503` on the first journey | A restarted server was started before the old one released the port; the old one was draining | Wait for the port to be free before starting the new server, and check the listener's working directory |
| `release.v1_exclusions` blocked | Learn & Play defaults on outside production | The two modes above: V1 is `ENABLE_LEARN_AND_PLAY=0`, `VITE_ENABLE_LEARN_AND_PLAY=0` |

Last full local result (#287 + the Talk layout fix), both modes, 42 journeys: Learn & Play **off**, 39 passed, 3
blocked (`play_comm`, `tablet_playtime`: Playtime is excluded; `voice_enrollment`: the recorder step is not
automated). Learn & Play **on**, 40 passed, 2 blocked (`release.v1_exclusions` by design; `voice_enrollment`).
No failures in either.

## Regression registry

Known defects: [`test/synthetics/regression-registry.json`](../test/synthetics/regression-registry.json)
