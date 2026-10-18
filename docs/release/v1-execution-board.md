# V1 execution board

Generated from `release/v1-execution-board.json` by `npm run render:release-control`; do not edit by hand.
Estimates are engineering days: optimistic / likely / pessimistic. Schedule against likely plus contingency.

| Id | Task | Track | Owner | Depends on | Estimate | External lead time | Proof level | Blocks release | Status |
|---|---|---|---|---|---|---|---|---|---|
| 0.0 | Hosted CI restored; branch protection enforces required checks | T1 | unassigned | — | 0.5/1/3 | Owner: gh auth login | L2 | yes | not_started |
| RC-1 | Evidence ledger and execution board | T1 | unassigned | — | 1/1.5/2 | — | L2 | yes | in_progress |
| 0.1 | BLM-wall exception file and guard change | T1 | unassigned | — | 1/1.5/3 | Owner fills approvedBy in release/blm-wall-exceptions.json | L2 | yes | blocked |
| 0.2 | integrate/block-b PR (block-b, VOICE-1, OBS-1) | T1 | unassigned | 0.0 | 0.5/1/2 | Owner review | L2 | yes | not_started |
| 0.3 | Talk + S3-4 follow-up PR (tablet-reliability) | T1 | unassigned | 0.0 | 0.5/1/2 | Owner review | L2 | yes | not_started |
| 0.4 | One voice reader for embedding deletes | T1 | unassigned | 0.2, 0.3 | 0.5/1/1.5 | — | L2 | no | not_started |
| 0.5 | blm-governance, platform-security, playtime-world PRs; dev → main | T1 | unassigned | 0.1, 0.2, 0.3 | 1/2/4 | Owner review | L2 | yes | not_started |
| 1.2 | Conformance matrix rows (137 missing), V1-critical first, rubric (a)–(d) | T1 | unassigned | — | 4/7/12 | — | L2 | yes | not_started |
| 1.1 | Conformance check in CI | T1 | unassigned | 1.2 | 0.25/0.5/1 | — | L2 | yes | not_started |
| 1.3p | Synthetic prerequisites 1.3a–d (personas, OTP reader, crisis suppression, disposable accounts) | T1 | unassigned | — | 2/4/7 | — | L2 | yes | not_started |
| 1.3 | Nine synthetic journeys + vertical slice | T1 | unassigned | 1.3p, 2.1 | 5/8/14 | — | L3 | yes | not_started |
| 1.4 | Visit packet test; offline cold-start synthetic step | T1 | unassigned | 4.1 | 1/2/4 | — | L3 | yes | not_started |
| 1.5 | Synthetic run report, Learn & Play off and on | T1 | unassigned | 1.3, 1.4 | 1/2/3 | — | L3 | yes | not_started |
| 1.7a | Resource-level authorization contracts (indirect ids) | T1 | unassigned | — | 3/5/8 | — | L2 | yes | in_progress |
| 1.7 | Child-access guard (if owner accepts) | T1 | unassigned | 1.7a | 2/4/7 | Owner decision before Part 1 closes | L2 | no | not_started |
| 1.8 | Linked-therapist journey read test | T1 | unassigned | — | 0.25/0.5/1 | — | L2 | no | not_started |
| 3.10 | Release gating beyond the tablet; ragEvidence flag; RL and pipeline unreachable | T1 | unassigned | — | 2/3/5 | — | L2 | yes | in_progress |
| 3.11 | Build-time exclusion via the Vite module graph | T1 | unassigned | — | 1/2/4 | Owner decides which modules | L2 | yes | not_started |
| 3.12 | Manifest and exclusion check in CI | T1 | unassigned | 3.10, 3.11 | 0.5/1/2 | — | L2 | yes | not_started |
| 4.5 | Release evidence: manifest environment, gate-status, RC traceability | T1 | unassigned | RC-1 | 1/2/3 | — | L4 | yes | not_started |
| V.0 | Record amendments A-10 to A-15 in docs/v1_intel §18 | T2 | unassigned | — | 0.25/0.5/1 | Owner approval | L0 | yes | not_started |
| 2.1b | Engage primary and backup BCBA | T2 | unassigned | — | — | Weeks; owner | L4 | yes | not_started |
| 2.1a | Sign-off packet without RAG | T2 | unassigned | — | 1/2/3 | — | L2 | yes | not_started |
| 2.1 | Per-pair signed-rules gate (production mode), empty state | T2 | unassigned | — | 3/5/8 | — | L2 | yes | in_progress |
| 2.1s | BCBA signs eligible pairs | T2 | unassigned | 2.1a, 2.1b | — | Reviewer availability | L4 | yes | not_started |
| 2.3 | Heuristic ADR (016) | T2 | unassigned | — | 1/1.5/3 | — | L0 | yes | in_progress |
| 2.4 | Recommendation labelling, empty states, clinical-claims copy check | T2 | unassigned | — | 1/2/3 | — | L2 | yes | in_progress |
| 2.5 | Crisis banner spec and state machine | T2 | unassigned | — | 2/3/5 | — | L3 | yes | in_progress |
| 2.2 | Rule-effectiveness report (formulas, flags, immutability) | T2 | unassigned | 0.0 | 5/8/12 | — | L2 | no | not_started |
| P5.permission | Autism Speaks written permission | T2 | unassigned | — | — | Unknown; deadline RC − 12 weeks | L4 | yes | not_started |
| P5.clinician | Clinician for tags, eval spec and scenarios | T2 | unassigned | — | — | Weeks; scenarios signed RC − 8 weeks | L4 | yes | not_started |
| P5.1 | RAG contract, flag, schema (migration + down; feedback on the deletion list) | T2 | unassigned | — | 2/3/5 | — | L2 | yes | not_started |
| P5.3 | Source registry and ingestion CLI; content policy | T2 | unassigned | P5.1 | 3/5/8 | — | L2 | yes | not_started |
| P5.5 | Retrieval, E1–E3 annotation, recommendation join with identity rules | T2 | unassigned | P5.3 | 4/6/10 | — | L2 | yes | not_started |
| P5.8 | EvidencePanel and feedback to help (F-2) | T2 | unassigned | P5.5, 2.4 | 3/5/8 | — | L2 | yes | not_started |
| P5.9 | Eval spec, harness and run on permitted sources | T2 | unassigned | P5.5, P5.clinician | 3/5/9 | Clinician time | L3 | yes | not_started |
| P5.10 | Evidence-quality weights (F-3) | T2 | unassigned | P5.8 | 3/5/8 | — | L2 | yes | not_started |
| P5.11 | RAG-4 review packets | T2 | unassigned | P5.5 | 1/2/3 | — | L2 | no | not_started |
| 3.1 | Cloud provider ADR (017) and accounts | T3 | unassigned | — | 1/2/3 | Owner choice and account access | L0 | yes | not_started |
| 3.4-8 | Provider-independent ops: runbooks, dashboards, alerts, collector scrubber, egress script | T3 | unassigned | — | 5/8/12 | — | L2 | yes | not_started |
| 3.2 | Infrastructure as code: staging and production | T3 | unassigned | 3.1 | 8/12/20 | Provisioning | L3 | yes | not_started |
| 3.3 | Build-once pipeline with migrations job and promotion | T3 | unassigned | 3.2 | 3/5/8 | — | L3 | yes | not_started |
| 3.9 | Staging gate: synthetics, drills, dependency-down Talk, egress | T3 | unassigned | 3.3, 3.4-8, 1.3 | 3/5/8 | — | L3 | yes | not_started |
| 4.1 | Capacitor spike, ADR-013 accepted, native app with offline Talk | T3 | unassigned | — | 5/8/15 | Apple enrollment (1–3 weeks); xcodebuild | L3 | yes | not_started |
| 4.1a | Native session and API base | T3 | unassigned | 4.1 | 2/4/7 | — | L3 | yes | not_started |
| 4.2 | Load tests (k6) incl. Talk under load | T3 | unassigned | 3.3 | 2/3/5 | — | L3 | yes | not_started |
| 4.4 | Metric-label check in CI | T3 | unassigned | — | 1/1.5/3 | — | L2 | no | not_started |
| 4.6 | TestFlight, consented pilot, Strix scan | T3 | unassigned | 4.1, 3.9, 7.1b | 5/10/20 | Pilot recruitment; Strix key | L4 | yes | not_started |
| 4.7 | App Store material and submission of the verified build | T3 | unassigned | 4.6, 6.2 | 2/3/5 | Apple review | L4 | yes | not_started |
| 6.5 | Support and incident ownership | T3 | unassigned | — | 0.5/1/2 | Owner names people | L4 | yes | not_started |
| 6.1 | Rename 'Diagnose' and audit caregiver copy | T4 | unassigned | — | 0.5/1/2 | Owner picks the name | L2 | yes | not_started |
| 6.2 | Audience and child-privacy classification (legal) | T4 | unassigned | — | — | 2–6 weeks counsel | L4 | yes | not_started |
| 6.3 | Accessibility requirements | T4 | unassigned | — | 1/2/3 | — | L0 | yes | not_started |
| 6.4 | Advisor and AAC review plan | T4 | unassigned | — | 0.5/1/2 | Advisor recruitment | L0 | yes | not_started |
| 7.1 | Design tokens and core caregiver screens; Talk visual QA | T4 | unassigned | 6.3 | 8/12/20 | — | L2 | yes | not_started |
| 7.1a | UX acceptance checks: reading level, tokens, target size, reflow, visual snapshots | T4 | unassigned | — | 3/5/8 | — | L2 | yes | not_started |
| 7.1b | Usability study, two rounds | T4 | unassigned | 7.1, 6.4 | 4/6/10 | Caregiver recruitment | L4 | yes | not_started |
| 7.2 | Customization verification (profile synthetic) | T4 | unassigned | 1.3p | 1/2/3 | — | L2 | no | not_started |
