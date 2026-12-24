# V1 evidence ledger

Generated from `release/v1-evidence-ledger.json` by `npm run render:release-control`; do not edit by hand.
Levels: L0 specified, L1 locally tested, L2 hosted CI, L3 staging or device, L4 release evidence accepted.

| Id | Criterion | Required | Best passing / status | Evidence | Plan items |
|---|---|---|---|---|---|
| V1.talk-independent | Talk AAC works independently of recommendation services | L3 (non-waivable) | L1 of L3 | L1 fail (local, 2026-10-17): client/src/pages/child/ChildTablet.talkNeverWaits.test.tsx › a failed session-log write shows the child no error, and the tap stays queued; L1 pass (local, 2026-10-17): full unit suite on feat/v1-tablet-reliability (local CI, check-and-test); L1 pass (local, 2026-10-17): server/voiceTtsProxy.limits.test.ts › deadlines on every voice-service call | 0.0, 0.3, 3.9, R.11 |
| V1.talk-offline | Talk works offline including cold start (A-4) | L3 (non-waivable) | none of L3 | none | 4.1, 1.4 |
| V1.learn-off | Supported Learn is off in V1 and nothing in V1 needs it (A-2, A-13) | L2 | none of L2 | none | 1.5, 3.10 |
| V1.records | ABC logs, care plans, outcomes and journey work correctly | L2 | L1 of L2 | L1 pass (local, 2026-10-17): server/routes/registerBehaviorRoutes*.test.ts and test/system/behavior-closed-loop (local CI on feat/blm-governance) | 1.2, 1.3, 1.8 |
| V1.therapist-authz | Therapist access is appropriately authorized | L3 (non-waivable) | L1 of L3 | L1 pass (local, 2026-10-17): server/routes/registerBehaviorRoutes.exportProfile.test.ts › linked-therapist allow and deny | 1.3, 1.7a, 1.8 |
| V1.blm-deterministic | BLM windowing, matching, scoring, inference and selection are deterministic and tested | L2 | L1 of L2 | L1 pass (local, 2026-10-17): shared/behavior/engine/*.test.ts and test/conformance/blm.conformance.test.ts | 0.0 |
| V1.heuristic-reproducible | The heuristic model produces reproducible outputs | L2 | L1 of L2 | L1 pass (local, 2026-10-17): test/conformance/rulesetVersion.test.ts | 2.3 |
| V1.rag-ingest-traced | Approved Autism Speaks resources can be ingested and traced to their sources | L3 | none of L3 | none | P5.3, P5.4, P5.permission |
| V1.rag-retrieval | RAG retrieves relevant passages for defined support categories | L3 | none of L3 | none | P5.5, P5.9 |
| V1.rag-interface | Evidence is returned through a documented, validated interface | L2 | none of L2 | none | P5.1 |
| V1.rag-rules | The heuristic uses retrieved evidence through predefined rules (A-10: E1–E3) | L2 | none of L2 | none | P5.6 |
| V1.rag-citations | Source references stay attached to recommendations | L2 | none of L2 | none | P5.6, P5.8 |
| V1.rag-not-actionable | Unsupported or irrelevant evidence never becomes an actionable recommendation (RAG never decides) | L2 (non-waivable) | none of L2 | none | P5.7 |
| V1.rag-fallback | Missing retrieval results trigger a safe fallback | L2 | none of L2 | none | P5.7 |
| V1.content-distinguished | The caregiver interface distinguishes deterministic recommendations from source-derived content | L2 | none of L2 | none | 2.4 |
| V1.gate-rejects | The instructional safety gate rejects prohibited or unsupported outputs | L2 (non-waivable) | L1 of L2 | L1 pass (local, 2026-10-17): server/routes/registerBehaviorRoutes.gate.test.ts › adds nothing the gate refuses, says why, and logs each refused choice | 0.0, 2.1 |
| V1.signed-pairs-only | Only BCBA-signed pattern→intervention pairs are switched on in production (A-12) | L4 (non-waivable) | L1 of L4 | L1 fail (local, 2026-10-16): npm run check:blm-evidence (20 problems: 9 unsigned live rows, 2 Emerging, 9 registry approvals ahead of the map); L1 pass (local, 2026-10-17): server/behavior/signedPairs.ts withSignoff probe: unsigned pair refused (unsigned_rule) in production, labelled draft elsewhere; old-version sign-off ignored; Strong/Moderate only; malformed file counts nothing signed; L1 fail (local, 2026-10-17): npm run check:blm-evidence (record vs evidence map: not-live, map-unsigned, strength mismatch, map ahead of record) | 2.1, 2.1a, 2.1b |
| V1.crisis-defined | Crisis banner behaviour is specified and never claims automated prediction (A-1, A-14) | L3 | L1 of L3 | L1 pass (local, 2026-10-17): server/crisisRoutes.test.ts (18) + shared/behavior/crisisCopy.test.ts (13): SOS and safety tile never suppressed, superseding, engine suppression kept, plain copy; reminder claim probed on MemoryStorage and Postgres | 2.5, 1.3 |
| V1.privacy | Persistence, privacy, authorization and error handling are verified | L3 (non-waivable) | L1 of L3 | L1 pass (local, 2026-10-17): test/system/account-deletion*.system.test.ts (19 pass on a fresh Postgres); L1 pass (local, 2026-10-17): server/http/responseLogPreview.test.ts and server/log.redact.test.ts; L1 pass (local, 2026-10-17): combined system tests of s3-4 + block-b + voice-1 + obs-1 + blm (81 pass) | Part 3, 1.7a |
| V1.rag-failure-safe | Retrieval failure does not impair Talk or core caregiver functions | L3 (non-waivable) | none of L3 | none | P5.7, 3.9 |
| V1.deferred-safe | Deferred functionality does not break shared dependencies | L2 | none of L2 | none | 1.5 |
| V1.feedback-loop | The feedback loop works (A-15): per-intervention outcome feedback, help through RAG, evidence-quality marks | L3 | L1 of L3 | L1 pass (local, 2026-10-17): server/routes/registerBehaviorRoutes.feedback.test.ts and shared/behavior/engine/outcomeCalibration.test.ts (F-1) | 5.F |
| V1.everyday-ux | Users find it pleasant and easy every day (A-15) | L4 | none of L4 | none | 7.1, 7.1a, 7.1b |
| V1.customization | User customization works (Talk board, voice, profile, parental controls, care plan) | L2 | none of L2 | none | 7.2, 1.2 |
| V1.no-fabricated-evidence | No fabricated skill evidence | L2 (non-waivable) | L1 of L2 | L1 pass (local, 2026-10-17): server/routes/registerLearnAndPlayRoutes.routineTrial.test.ts › answers 422 ROUTINE_TRIAL_REFUSED, records nothing | 0.0, 0.2 |
| V1.no-history-rewrite | Historical data is never silently rewritten | L2 (non-waivable) | L1 of L2 | L1 pass (local, 2026-10-17): ci-deep deploy-rollback drill (applied-migration checksum enforced) | 2.2 |
| RC.code-intact | Existing features and their code remain intact | L2 | none of L2 | none | 0.5 |
| RC.dev-isolation | New features can be developed without entering the release | L2 | none of L2 | none | 0.0, 0.5 |
| RC.re-enable | Excluded features can be enabled later without reconstruction | L2 | L1 of L2 | L1 pass (local, 2026-10-17): shared/featureRegistry.test.ts and featureRegistry.wiring.test.ts (dev unit suite) | 3.10 |
| RC.prod-defaults | Production defaults prevent accidental exposure | L2 | none of L2 | none | 3.10, 3.12 |
| RC.build-exclusion | Build-time exclusion works for modules designated absent | L2 | none of L2 | none | 3.11 |
| RC.regression-baseline | Regression tests pass, with baseline failures accounted for | L2 | none of L2 | L1 fail (local, 2026-10-17): full unit suite on dev (3 Talk client tests fail) | 0.3 |
| RC.traceable | The release artifact is traceable to its source commit and feature manifest | L4 | none of L4 | none | 4.5 |
| RC.reproducible | Feature availability is reproducible for a release configuration | L2 | none of L2 | none | 3.12 |
| RC.prod-build-tested | The actual production build was tested before submission | L3 | none of L3 | none | 4.1, 4.6 |
| RC.submitted-matches | The submitted artifact matches the verified release candidate | L4 | none of L4 | none | 4.5, 4.7 |
| V3.backend-authz | Hiding a feature in the client never substitutes for backend authorization (§3) | L2 (non-waivable) | L1 of L2 | L1 pass (local, 2026-10-17): server/routes/voiceRoutes.authorization.test.ts (6 routes + owner control) | 1.7a, 3.10 |
| V3.playtime-removal-safe | Removing Playtime breaks no shared component, navigation or communication (§4) | L2 | none of L2 | none | 3.10, 1.5 |
| V3.no-clinical-claims | The BLM never diagnoses or claims causation; no false clinical claims (§5, §14.11) | L2 | none of L2 | none | 2.4, 6.1 |
| V3.heuristic-must-nots | The heuristic never invents evidence, treats similarity as proof, infers cause or promotes retrieved text (§6) | L2 | none of L2 | none | 2.3, P5.7 |
| V3.rag-governance | RAG governance (§7.6): no child identifiers out, provenance, freshness, no endorsement, policies before ingestion | L2 | none of L2 | none | P5.3, P5.12 |
| V3.gate-properties | The gate validates eligibility, rejects unsupported output, cannot be bypassed by RAG and fails safe (§8) | L2 (non-waivable) | L1 of L2 | L1 pass (local, 2026-10-17): server/routes/registerBehaviorRoutes.gate.test.ts | P5.7 |
| V3.monitoring | Operational logs and error monitoring without child data (§9) | L3 | L1 of L3 | L1 pass (local, 2026-10-17): OBS-1 tests: talkMetrics, outboxRelay.oldestAge, quarantineMetrics, telemetryIds.unkeyed; L1 pass (local, 2026-10-17): observability-rules workflow (promtool rules and dashboard queries) | 3.5, 3.6, 3.7 |
| V3.capacitor | Capacitor evaluated first: speech, accessibility, storage, cold start, background and resume (A-5) | L3 | none of L3 | none | 4.1 |
| V3.assessment-ai-off | Assessment AI analysis is off in production (A-8) | L2 | L1 of L2 | L1 pass (local, 2026-10-17): server/routes/registerAssessmentRoutes.aiFlag.test.ts (dev unit suite) | 0.0 |
| OPS.hosted-ci | Hosted CI passes at merge and release-candidate commits | L2 (non-waivable) | none of L2 | none | 0.0 |
| OPS.drills | Restore, rollback, alert-delivery and dependency-failure drills succeed | L3 | L1 of L3 | L1 pass (local, 2026-10-17): ci-deep deploy-rollback drill; L1 pass (local, 2026-10-17): ci-deep backup-restore drill | Part 3 |
| SEC.findings | No open critical or high authorization or child-isolation finding; Strix scan triaged | L4 (non-waivable) | none of L4 | none | 4.6 |
