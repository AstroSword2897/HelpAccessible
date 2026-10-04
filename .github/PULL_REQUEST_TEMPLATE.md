## Summary

<!-- What and why (1–3 sentences). One logical change per PR. -->

## Requirements

<!-- Written before the code: inputs, outputs, invariants, failure cases, security/performance needs.
     For features, link requirements/<feature>.md (see requirements/TEMPLATE.md). -->

## Decisions made by a person

<!-- Interfaces, data flow, boundaries and contracts chosen by the owner, not by an AI tool.
     Name who decided, and anything that deviates from the agreed plan. -->

## AI involvement

- [ ] None
- [ ] Assisted (suggestions, review, tests only)
- [ ] Generated (an AI tool wrote substantive code)

<!-- If assisted/generated: which files, and keep the `Co-Authored-By` / `AI-Assisted:` trailers on
     the commits so `npm run report:ai-changes` can track downstream reverts and fixes. -->

## Verification

| Check | Command | Result |
|---|---|---|
| Negative test fails on `main` first | | |
| Unit tests | `npx vitest run` | |
| Typecheck | `npm run check` | |
| Relevant guards | `npm run check:…` | |
| System tests (new DB path) | `npm run verify:prodlike` | |

<!-- Report observed results only: PASS / FAIL / NOT RUN (reason). Never mark a check you didn't run. -->

## Review checklist

- [ ] **Diff:** every changed line read; no unrelated changes; every new or changed dependency listed and justified
- [ ] **Architecture:** the change lives in the module that owns it; no new coupling across boundaries (e.g. Playtime ↔ behavior engine), no duplicated utilities
- [ ] **Edge cases tested:** invalid, boundary, empty/null, concurrent, and failure/timeout paths, not just the happy path
- [ ] **Security** (auth, child data, child mode, secrets): reviewed by a person; CI Security workflow green
- [ ] **Ownership:** the author can explain the purpose, invariants, failure modes and dependencies of every line
- [ ] **Re-validated after the last edit:** the full pipeline re-ran after any AI follow-up change

## Monitoring and rollback

<!-- Metrics/logs/alerts that will show this working (or failing) after merge, and how to roll back
     (flag, revert, down migration). Write "N/A" with a reason if nothing runtime changes. -->

## Documentation

- [ ] [`ARCHITECTURE.md`](../ARCHITECTURE.md) updated if this PR changes services, data models, APIs, event flows, adaptive/behavior engines, voice/ML, or infra — or **N/A** (no architectural behavior change)
- [ ] Related `docs/*` / README env notes updated when claims live outside ARCHITECTURE.md

## Notes for reviewers

<!-- Optional: links, screenshots, follow-ups. -->
