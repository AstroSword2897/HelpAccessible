# V1 test requirements and release gates

**Status:** Approved by the owner (2026-10-15). The gates live in `release/test-gates.json`, and this file
defines what the rows mean.

All thresholds are proposed V1 baselines and will be re-evaluated after the first two weeks of production
traffic.

## 1. What counts as evidence

A gate is **Verified** only with a recorded result for one exact build:

| Field | Meaning |
|---|---|
| `commitSha` | Full SHA of the build tested (the `release` that `/health` reports) |
| `environment` | `ci`, `local`, `staging`, `production`, or `device:<model>/<os>` |
| `configHash` | SHA-256 of the resolved configuration (release manifest + non-secret env), so two runs can be compared |
| `flags` | Feature-flag state at test time (`npm run release:manifest`) |
| `command` | The exact command or procedure run |
| `location` | Where the output is kept: CI run URL, artifact path, or a file under `docs/evidence/` |
| `reviewer` | Who checked the result (a person, not the author of the change, for manual gates) |
| `recordedAt` | ISO timestamp |
| `outcome` | `pass` or `fail`, plus measured values where the criterion has numbers |

These never count as a pass: that a test file exists; a merged PR; a green suite with skipped or `BLOCKED`
cases; a result from a different SHA; missing telemetry; an unperformed manual check; App Store
acceptance.

## 2. Status

| Status | Rule |
|---|---|
| Verified | Evidence present, `outcome: pass`, SHA equals the release candidate, and younger than `maxEvidenceAgeDays` |
| Partially | Some sub-criteria pass with evidence; the row says which are missing |
| Unverified | No evidence, stale evidence, or evidence from another SHA. The default |
| Blocked-on-staging / -code / -device / -owner / -legal | Cannot run until `blockedBy` is resolved. The suffix names what it waits for: the staging environment, code not yet written, a real iOS device build, an owner action, or the legal review. Never counts as passed |
| Failed | Evidence with `outcome: fail` for the current candidate |

A release candidate is qualified only when every row with `v1Required: true` is Verified and all cite the
same `commitSha` (ADR-014: the `release/v1.0` tag). A check that enforces this is planned in Block C.
Until then the file is reviewed by hand at go/no-go.

## 3. Test layers

| Layer | Where | Runs |
|---|---|---|
| Unit and route | `vitest` (`npm test`) | every PR (CI) |
| System | `vitest.system.config.ts` against Postgres | every PR (CI) and on the combination of open branches |
| Synthetic journeys | `test/synthetics` (Playwright + catalog) | CI, then scheduled against staging and production (`synthetics.yml`), with Learn & Play off and on |
| Load | k6 (`k6-session-logs.js`, more planned) | staging |
| Chaos and drills | staging procedures in `deploy/runbooks/` | before production, then on a schedule |
| Device and pilot | real iOS devices, VoiceOver, consented caregivers | before submission |

## 4. Gate areas

The rows are in `release/test-gates.json`. In summary:

- **Reliability and recovery:** Talk availability, no lost taps offline, Talk with each dependency down,
  restore drill, deletion surviving a restore, rolling deploy and rollback, migrations.
- **Performance:** recommendations latency, pipeline median, Talk under load, time to interactive, soak.
- **Accessibility:** axe on Talk and caregiver pages, VoiceOver on devices, tablet viewports.
- **Usability:** a consented pilot with caregivers and autistic or AAC advisors.
- **Security and privacy:** Strix, dependency, secret and SAST scans, isolation, child-mode allowlist,
  deletion from every store, egress, edge TLS, backup encryption, telemetry redaction.
- **Function:** no fabricated skill evidence, release manifest matches the build, the conformance matrix,
  the installed iOS app.
- **Operations:** alert delivery to a named owner, telemetry pipeline end to end.
- **Retention measurement:** blocked on the legal review (`docs/V1_DATA_GOVERNANCE.md` §5).

## 5. Adding or changing a gate

A change that adds a V1 feature adds its row in the same PR. Loosening a threshold, or setting
`v1Required` to false, needs the owner's approval, recorded in the PR.
