# V1 validation status

Generated from `release/v1-validation-registry.json` by `npm run render:v1-registry`; do not edit by hand.
Release state is derived from `shared/featureRegistry.ts` and `release/v1-evidence-ledger.json`; nothing here
approves a feature. Levels: L0 specified, L1 locally tested, L2 hosted CI, L3 staging or device, L4 accepted.

| Id | Class | Decision | Flags | Ledger (best passing of required) | Tests | Clinical review | Title |
|---|---|---|---|---|---|---|---|
| abc-logs | core_capability | always_on | — | V1.records L1 of L2 | 2 | not required | ABC observation logs |
| accounts-auth | core_capability | always_on | — | V3.backend-authz L1 of L2 | 4 | not required | Accounts, sign-in, sessions and password recovery |
| adaptive-ui | core_capability | always_on | — | — | 4 | slp_aac | Child tablet adaptive engine, reducer, structural safety gate and UI contract |
| advanced-data-pipeline | infrastructure | excluded | — | V1.deferred-safe none of L2 | 0 (gap) | not required | Advanced event-to-feature-to-learning pipeline |
| assessment-ai-analysis | feature | release_flag | assessmentAiAnalysis: off in V1.0 | V3.assessment-ai-off L1 of L2 | 1 | multidisciplinary | Assessment free text sent to OpenAI |
| blm | core_capability | always_on | — | V1.blm-deterministic L1 of L2; V3.no-clinical-claims none of L2 | 5 | behavior_clinical | Behavioral Learning Module: windowing, matching, scoring, inference, selection |
| care-plans | core_capability | always_on | — | V1.records L1 of L2 | 2 | not required | Care plans |
| child-journey | core_capability | always_on | — | V1.records L1 of L2 | 2 | behavior_clinical | Child journey and history |
| child-profiles-access | core_capability | always_on | — | V1.therapist-authz L1 of L3 | 3 | not required | Child profiles, caregiver and therapist access |
| crisis | core_capability | always_on | — | V1.crisis-defined L1 of L3 | 4 | behavior_clinical | Crisis banner and engine |
| customization | core_capability | always_on | — | V1.customization none of L2 | 2 | not required | User customization: Talk board, voice, profile, parental controls |
| database-migrations | infrastructure | always_on | — | — | 2 | not required | Database schema and migrations |
| deploy-and-recovery | infrastructure | always_on | — | OPS.drills L1 of L3 | 0 (gap) | not required | Deploy, rollback, backup and restore |
| everyday-ux | core_capability | always_on | — | V1.everyday-ux none of L4 | 0 (gap) | not required | Everyday ease and aesthetic appeal |
| feedback-loop | core_capability | always_on | — | V1.feedback-loop L1 of L3 | 3 | behavior_clinical | Per-intervention outcome feedback and the caregiver feedback loop |
| heuristic-model | core_capability | always_on | — | V1.heuristic-reproducible L1 of L2; V3.heuristic-must-nots none of L2 | 2 | behavior_clinical | Heuristic support model (BLM rule stage, ADR-016) |
| instructional-safety-gate | core_capability | always_on | — | V1.gate-rejects L1 of L2; V1.signed-pairs-only L1 of L4; V3.gate-properties L1 of L2 | 3 | behavior_clinical | Instructional safety gate and signed pairs |
| native-shell | infrastructure | always_on | — | V3.capacitor none of L3 | 0 (gap) | not required | iOS delivery: native shell or browser (A-5) |
| observability | infrastructure | always_on | — | V3.monitoring L1 of L3 | 3 | not required | Operational logs, metrics and error monitoring |
| outcomes-progress | core_capability | always_on | — | V1.records L1 of L2 | 2 | behavior_clinical | Outcomes and progress tracking |
| playtime-learn | feature | excluded | learnAndPlay: off in V1.0; lapThemeResolver: off in V1.0; lapCaregiverOverride: off in V1.0; lapKidOnboarding: off in V1.0; lapIllustratedWorld: off in V1.0; lapGameFeel: off in V1.0 | V1.learn-off none of L2; V3.playtime-removal-safe none of L2; V1.deferred-safe none of L2; RC.re-enable L1 of L2 | 3 | slp_aac | Playtime with Learn (hidden in V1) |
| rag-evidence | feature | release_flag | ragEvidence: off in V1.0 | V1.rag-ingest-traced none of L3; V1.rag-retrieval none of L3; V1.rag-interface none of L2; V1.rag-rules none of L2; V1.rag-citations none of L2; V1.rag-not-actionable none of L2; V1.rag-fallback none of L2; V1.rag-failure-safe none of L3; V3.rag-governance none of L2; V1.content-distinguished none of L2 | 3 | multidisciplinary | Source evidence on recommendations (RAG, annotate only) |
| recommendations | core_capability | always_on | — | V1.content-distinguished none of L2 | 3 | behavior_clinical | Deterministic caregiver recommendations |
| release-control | release_control | always_on | — | RC.code-intact none of L2; RC.dev-isolation none of L2; RC.prod-defaults none of L2; RC.build-exclusion none of L2; RC.regression-baseline none of L2; RC.traceable none of L4; RC.reproducible none of L2; RC.prod-build-tested none of L3; RC.submitted-matches none of L4; OPS.hosted-ci none of L2 | 4 | not required | Release control: flags, manifest, evidence ledger, this registry |
| security-privacy | core_capability | always_on | — | V1.privacy L1 of L3; V1.no-history-rewrite L1 of L2; SEC.findings none of L4 | 4 | not required | Security, privacy, deletion and data integrity |
| sequential-rl | feature | excluded | — | V1.deferred-safe none of L2 | 0 (gap) | not required | Sequential RL |
| skill-baseline | core_capability | always_on | — | V1.no-fabricated-evidence L1 of L2 | 3 | multidisciplinary | Skill baseline (setup questionnaire) |
| talk | core_capability | always_on | — | V1.talk-independent L1 of L3; V1.talk-offline none of L3 | 5 | slp_aac | Talk AAC board and core communication |
| ui-refresh | feature | release_flag | uiRefresh: off in V1.0 | — | 6 | not required | UI refresh: intensity tiers, tokens and pressable components |

## Unvalidated or incomplete

- adaptive-ui: no ledger criterion
- adaptive-ui: clinical review required (slp_aac)
- advanced-data-pipeline: test gap: No automated check yet that V1 runs without it; build-time exclusion is SP-7c
- advanced-data-pipeline: ledger criteria with no passing evidence (V1.deferred-safe)
- assessment-ai-analysis: clinical review required (multidisciplinary)
- blm: ledger criteria with no passing evidence (V3.no-clinical-claims)
- blm: clinical review required (behavior_clinical)
- child-journey: clinical review required (behavior_clinical)
- crisis: clinical review required (behavior_clinical)
- customization: ledger criteria with no passing evidence (V1.customization)
- database-migrations: no ledger criterion
- deploy-and-recovery: test gap: Exercised by drills (scripts/drill-*.sh), not by automated tests; drill results are ledger evidence for OPS.drills
- everyday-ux: test gap: No automated UX acceptance check yet (board 7.1a); accessibility scan is audit F-15
- everyday-ux: ledger criteria with no passing evidence (V1.everyday-ux)
- feedback-loop: clinical review required (behavior_clinical)
- heuristic-model: ledger criteria with no passing evidence (V3.heuristic-must-nots)
- heuristic-model: clinical review required (behavior_clinical)
- instructional-safety-gate: clinical review required (behavior_clinical)
- native-shell: not built: No native project yet (audit F-17); the decision is SP-12a's ADR
- native-shell: test gap: Not built
- native-shell: ledger criteria with no passing evidence (V3.capacitor)
- outcomes-progress: clinical review required (behavior_clinical)
- playtime-learn: ledger criteria with no passing evidence (V1.learn-off, V3.playtime-removal-safe, V1.deferred-safe)
- playtime-learn: clinical review required (slp_aac)
- rag-evidence: ledger criteria with no passing evidence (V1.rag-ingest-traced, V1.rag-retrieval, V1.rag-interface, V1.rag-rules, V1.rag-citations, V1.rag-not-actionable, V1.rag-fallback, V1.rag-failure-safe, V3.rag-governance, V1.content-distinguished)
- rag-evidence: clinical review required (multidisciplinary)
- recommendations: ledger criteria with no passing evidence (V1.content-distinguished)
- recommendations: clinical review required (behavior_clinical)
- release-control: ledger criteria with no passing evidence (RC.code-intact, RC.dev-isolation, RC.prod-defaults, RC.build-exclusion, RC.regression-baseline, RC.traceable, RC.reproducible, RC.prod-build-tested, RC.submitted-matches, OPS.hosted-ci)
- security-privacy: ledger criteria with no passing evidence (SEC.findings)
- sequential-rl: test gap: No automated check yet that V1 has no Sequential RL dependency; build-time exclusion is SP-7c
- sequential-rl: ledger criteria with no passing evidence (V1.deferred-safe)
- skill-baseline: clinical review required (multidisciplinary)
- talk: ledger criteria with no passing evidence (V1.talk-offline)
- talk: clinical review required (slp_aac)
- ui-refresh: no ledger criterion
