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
| 2.1a | Sign-off packet without RAG | T2 | unassigned | — | 1/2/3 | — | L2 | yes | in_progress |
| 2.1 | Per-pair signed-rules gate (production mode), empty state | T2 | unassigned | — | 3/5/8 | — | L2 | yes | in_progress |
| 2.1s | BCBA signs eligible pairs | T2 | unassigned | 2.1a, 2.1b | — | Reviewer availability | L4 | yes | not_started |
| 2.3 | Heuristic ADR (016) | T2 | unassigned | — | 1/1.5/3 | — | L0 | yes | in_progress |
| 2.4 | Recommendation labelling, empty states, clinical-claims copy check | T2 | unassigned | — | 1/2/3 | — | L2 | yes | in_progress |
| 2.5 | Crisis banner spec and state machine | T2 | unassigned | — | 2/3/5 | — | L3 | yes | in_progress |
| 2.2 | Rule-effectiveness report (formulas, flags, immutability) | T2 | unassigned | 0.0 | 5/8/12 | — | L2 | no | in_progress |
| P5.permission | Autism Speaks written permission | T2 | unassigned | — | — | Unknown; deadline RC − 12 weeks | L4 | yes | not_started |
| P5.clinician | Clinician for tags, eval spec and scenarios | T2 | unassigned | — | — | Weeks; scenarios signed RC − 8 weeks | L4 | yes | not_started |
| P5.1 | RAG contract, flag, schema (migration + down; feedback on the deletion list) | T2 | unassigned | — | 2/3/5 | — | L2 | yes | in_progress |
| P5.3 | Source registry and ingestion CLI; content policy | T2 | unassigned | P5.1 | 3/5/8 | — | L2 | yes | in_progress |
| P5.5 | Retrieval, E1–E3 annotation, recommendation join with identity rules | T2 | unassigned | P5.3 | 4/6/10 | — | L2 | yes | in_progress |
| P5.8 | EvidencePanel and feedback to help (F-2) | T2 | unassigned | P5.5, 2.4 | 3/5/8 | — | L2 | yes | in_progress |
| P5.9 | Eval spec, harness and run on permitted sources | T2 | unassigned | P5.5, P5.clinician | 3/5/9 | Clinician time | L3 | yes | in_progress |
| P5.10 | Evidence-quality weights (F-3) | T2 | unassigned | P5.8 | 3/5/8 | — | L2 | yes | in_progress |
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
| E2E-007 | Crisis and invite emails use the same transport as password reset (Mailgun, then SMTP, then Resend) | T2 | unassigned | D-6 | 0.5/1/2 | — | L2 | yes | in_progress |
| E2E-009 | Changing the password signs out every other session | T1 | unassigned | D-6 | 0.5/1/2 | — | L2 | yes | in_progress |
| E2E-010 | Sign-off is enforced in every environment that is not explicitly non-production | T2 | unassigned | D-6 | 0.5/1/2 | — | L2 | yes | in_progress |
| E2E-011 | Rate limits use the client address Express trusts, not a spoofable header | T1 | unassigned | D-6 | 0.5/1/2 | — | L2 | yes | in_progress |
| V1-5 | Pinch-zoom allowed (accessibility) | T1 | unassigned | D-6 | 0.5/1/2 | — | L2 | yes | in_progress |
| VERIFY-3 | A malformed session cookie gets 401 JSON, never 500 with a stack trace | T1 | unassigned | D-6 | 0.5/1/2 | — | L2 | yes | in_progress |
| RAG-F1 | Evidence feedback endpoint is off while RAG is off | T2 | unassigned | D-6 | 0.5/1/2 | — | L2 | yes | in_progress |
| SIGN-2 | ABC Log hides suggestions the sign-off gate refused; reasons in plain words | T2 | unassigned | D-6 | 0.5/1/2 | — | L2 | yes | in_progress |
| MAIL-1 | A failed email records the provider's reason (addresses masked) | T2 | unassigned | D-6 | 0.5/1/2 | — | L2 | yes | in_progress |
| H2 | 'Do this' only links where the step can be done; offline steps say so | T2 | unassigned | D-6 | 0.5/1/2 | — | L2 | yes | in_progress |
| D-1 | Setup can't be skipped or falsely reported saved (server setup record) | T1 | unassigned | D-6 | 0.5/1/2 | — | L2 | yes | in_progress |
| D-2 | No child data or request to outside hosts (local avatars and fonts) | T1 | unassigned | D-6 | 0.5/1/2 | — | L2 | yes | in_progress |
| D-3 | 'Get help' works on a new alert | T2 | unassigned | D-6 | 0.5/1/2 | — | L2 | yes | in_progress |
| D-4 | A critical alert is never hidden behind a newer one | T2 | unassigned | D-6 | 0.5/1/2 | — | L2 | yes | in_progress |
| D-8 | The engine alert raised by an SOS is delivered | T2 | unassigned | D-6 | 0.5/1/2 | — | L2 | yes | in_progress |
| D-9 | No crisis email to an expired or revoked therapist | T2 | unassigned | D-6 | 0.5/1/2 | — | L2 | yes | in_progress |
| D-11 | A recorded revocation can't leave a pair signed (strict sign-off file) | T2 | unassigned | D-6 | 0.5/1/2 | — | L2 | yes | in_progress |
| D-12 | One meaning of 'production' (NODE_ENV or AUXEL_ENV) | T1 | unassigned | D-6 | 0.5/1/2 | — | L2 | yes | in_progress |
| D-13 | A suggestion card never implies it was saved ('Suggested goal' vs 'Your goal') | T2 | unassigned | D-6 | 0.5/1/2 | — | L2 | yes | in_progress |
| D-14 | An ABC entry keeps the time it happened (not future, at most 90 days back) | T2 | unassigned | D-6 | 0.5/1/2 | — | L2 | yes | in_progress |
| D-15 | Support keys act: Break and 'Open support' open the calm view; caregiver sees requests | T1 | unassigned | D-6 | 0.5/1/2 | — | L2 | yes | in_progress |
| D-31 | Plain words for caregivers: suggestion cards, goals (v1.1.0), reasons, ABC Log, journey summary | T2 | unassigned | D-6 | 0.5/1/2 | — | L2 | yes | in_progress |
| D-32 | Child Progress page replaces 'Adaptive Engine' in the caregiver menu | T2 | unassigned | D-6 | 0.5/1/2 | — | L2 | yes | in_progress |
| D-33 | Crisis alerts: never 'call 911'; a pattern alert names its pattern; 'Email: not sent' when none was queued | T2 | unassigned | D-6 | 0.5/1/2 | — | L2 | yes | in_progress |
| D-6 | Commit the batch, one commit per ticket | T1 | unassigned | — | 0.5/1/1 | Owner go-ahead to commit | L2 | yes | blocked |
| D-5 | The fixes reach dev and main (PR, review, merge) | T1 | unassigned | D-6, 0.0 | 0.5/1/2 | Owner review | L2 | yes | not_started |
| D-10 | Crisis email reaches real caregivers (verified sending domain, webhook key) | T2 | unassigned | — | 0.5/1/2 | Owner: Mailgun domain, DNS, sending key, webhook signing key | L2 | yes | blocked |
| D-16 | 'What's next' first-then card on Talk (A-16) | T2 | unassigned | — | 1/1/2 | Owner approves A-16 in docs/v1_intel §18 | L2 | yes | blocked |
| D-18 | Grafana with synthetic data | T3 | unassigned | — | 0.5/1/2 | Owner starts Docker Desktop | L1 | no | blocked |
| D-30 | Skill state in the BLM (ruleset bump, wall exception, re-sign) | T2 | unassigned | — | 0.5/1/2 | First BCBA sign-off | L2 | no | blocked |
| D-19 | Crisis side effects: claim retries, reminders as rows, failures before a row, job alerts | T2 | unassigned | — | 1/1.5/3 | — | L2 | yes | in_progress |
| D-20 | Rule-effectiveness privacy: no differencing leak, startup run, kill mutants M2/M3/M5/M9 | T2 | unassigned | 2.2 | 0.5/1/2 | — | L2 | yes | in_progress |
| D-21 | Evidence weights job runs only while RAG is on | T2 | unassigned | — | 0.1/0.2/0.5 | — | L2 | yes | in_progress |
| D-22 | Proof gaps: exact refusal messages, therapist link cases, cross-family child signal | T1 | unassigned | — | 0.5/1/1.5 | — | L2 | yes | not_started |
| D-23 | Audit addendum (six auditors) and final run in the audit docs | T1 | unassigned | — | 0.5/1/2 | — | L2 | no | not_started |
| D-24 | Local backup and restore drill | T3 | unassigned | — | 0.1/0.2/0.5 | — | L2 | yes | not_started |
| D-34 | Adaptive limits reach the Talk board (choice count, density, sensory), or are removed | T2 | unassigned | — | 0.5/1/2 | Owner decision: apply or drop | L2 | no | in_progress |
| D-35 | Plain words on Overview's learner journey and weekly support plan | T2 | unassigned | — | 0.5/1/2 | — | L2 | no | not_started |
| D-36 | V1 docs rewritten plainly (crisis spec, backlog tickets, audit docs) | T1 | unassigned | — | 0.5/1/2 | — | L2 | no | in_progress |
| D-26 | Talk UI direction: icons on support keys, message bar, fixed categories | T1 | unassigned | D-15 | 0.5/1/2 | — | L2 | no | not_started |
| D-27 | Caregiver Home 'Continue setup' from the server setup record | T1 | unassigned | D-1 | 0.2/0.5/1 | — | L2 | no | not_started |
| D-28 | Accessibility: contrast fixes; VoiceOver, Switch Control, large text on device | T1 | unassigned | 4.1 | 0.5/1/2 | — | L2 | no | not_started |
| D-29 | Better ABC data with a BCBA: no preset severity, tag prompt, recovery time | T2 | unassigned | — | 0.5/1/2 | BCBA wording | L2 | no | not_started |
| D-37 | The assessment says "complete" only after the server saved it; a failed save says "not saved" and keeps the answers | T2 | unassigned | — | 0.2/0.3/0.5 | — | L2 | yes | in_progress |
| D-38 | App logs reach Loki in development (the pino bridge does not hook under tsx ES modules) | T3 | unassigned | — | 0.2/0.5/1 | — | L1 | no | not_started |
| D-39 | Synthetic journeys can run repeatedly: screen_time, vertical_slice and intervention_complete use a fresh household each run | T1 | unassigned | — | 0.1/0.2/0.5 | — | L1 | no | in_progress |
| D-40 | A new child starts on the Playful theme (was Calm); saved choices unchanged | T1 | unassigned | — | 0.1/0.2/0.3 | — | L2 | no | in_progress |
| D-41 | Adaptive help goes up and down on Talk (assessed baseline reaches a locked tablet; sensory load settles) | T1 | unassigned | — | 0.2/0.5/1 | — | L2 | no | in_progress |
| D-42 | Hard moments the child reports on the AAC board are recorded and shown on Progress | T1 | unassigned | — | 0.2/0.5/1 | — | L2 | no | in_progress |
| D-43 | Overview drops the 'Getting started' panel; the page moves up | T1 | unassigned | — | 0.2/0.5/1 | — | L2 | no | in_progress |
| D-44 | RAG connected to recommendations (P5.6): evidence field from the route handler, never inside the BLM | T2 | unassigned | — | 0.2/0.5/1 | — | L2 | no | in_progress |
| D-45 | Postgres evidence search fixed: every search failed with a SQL syntax error (missing comma since 0bab10a) | T2 | unassigned | — | 0.2/0.5/1 | — | L2 | no | in_progress |
| D-46 | Progress counts today: every tablet count left out the current day | T1 | unassigned | — | 0.2/0.5/1 | — | L2 | no | in_progress |
| D-47 | A second Done while an idea rests is the same completion | T2 | unassigned | — | 0.2/0.5/1 | — | L2 | no | in_progress |
| D-48 | Talk successes grouped into one adaptive event (count) | T2 | unassigned | — | 0.2/0.5/1 | — | L2 | no | in_progress |
| D-49 | Load evidence for the BLM and adaptive engine (npm run bench:engines) | T2 | unassigned | — | 0.2/0.5/1 | — | L2 | no | in_progress |
| D-50 | Clearing a child's cached recommendations works again | T2 | unassigned | — | 0.2/0.5/1 | — | L2 | no | in_progress |
