# Architecture decision records: index

Master audit OPS-03 (2026-11). Two numbers are used twice and 013 is missing from this folder. Nothing is renumbered here, because renumbering is an owner decision (`docs/audit/REMAINING_WORK_PLAN.md` P1-29). Until then, **cite an ADR by its file name, or by number plus topic** (e.g. "ADR-004 instructional safety"), never by number alone.

| Number | File | Title | Status |
|---|---|---|---|
| 001 | [001-mlplatform-schema-objects.md](001-mlplatform-schema-objects.md) | Objects in the `mlplatform` schema (scaffold) | Accepted |
| 002 | [002-auth-schema-dual-write.md](002-auth-schema-dual-write.md) | Auth schema dual-write (transition window) | Accepted |
| 003 ⚠ | [003-auth-service-verify-reader.md](003-auth-service-verify-reader.md) | Auth-service verify-only reader of schema `auth` | Accepted |
| 003 ⚠ | [003-behavior-recommendations-derived.md](003-behavior-recommendations-derived.md) | Behavior recommendations are derived-only | Accepted |
| 004 ⚠ | [004-auth-service-write-owner.md](004-auth-service-write-owner.md) | Auth-service session write-owner cutover (follow-up) | Proposed |
| 004 ⚠ | [004-instructional-safety-decision.md](004-instructional-safety-decision.md) | Instructional safety decision (the `source:"ml"` gate) | Accepted |
| 005 | [005-aac-inference-confidence.md](005-aac-inference-confidence.md) | AAC inference confidence, defaults, and promotion bars | Accepted |
| 006 | [006-play-comm-compose-removal.md](006-play-comm-compose-removal.md) | Play-comm compose tile-picker removal (keep AAC shadow) | Accepted |
| 007 | [007-inference-service-reader.md](007-inference-service-reader.md) | Inference-service reader of `mlplatform` | Accepted |
| 008 | [008-aac-schema-dual-write.md](008-aac-schema-dual-write.md) | AAC schema dual-write, partitioning, and retention | Accepted |
| 009 | [009-assessment-schema-extraction.md](009-assessment-schema-extraction.md) | Assessment schema extraction | Accepted |
| 010 | [010-assessment-psychometrics-shadow.md](010-assessment-psychometrics-shadow.md) | Assessment psychometrics shadow scoring | Accepted |
| 011 | [011-multimodal-foundation-rfc.md](011-multimodal-foundation-rfc.md) | Multimodal foundation (AUX-127), RFC only | Proposed |
| 012 | [012-metric-instance-identity.md](012-metric-instance-identity.md) | Metric instance identity | Proposed |
| 013 | [013-native-ios-delivery.md](013-native-ios-delivery.md) | Native iOS delivery: native shell or browser (SP-12a; supersedes the 2026-10-10 draft branch) | Proposed |
| 014 | [014-release-branches-and-promotion.md](014-release-branches-and-promotion.md) | Release branches and promotion. **Conflicts with practice:** PRs go to `main`, not `dev` (OPS-03) | Accepted |
| 015 | [015-rag-evidence-annotation.md](015-rag-evidence-annotation.md) | RAG evidence annotates; the BLM heuristic decides | Accepted |
| 016 | [016-heuristic-support-model.md](016-heuristic-support-model.md) | The heuristic support model in V1 | Proposed |
| 017 | (free) | Proposed in the production-readiness plan for "reviewed support knowledge" | — |
| 018 | (proposed) | Knowledge graph: [../architecture/KNOWLEDGE_GRAPH_FRAMEWORK.md](../architecture/KNOWLEDGE_GRAPH_FRAMEWORK.md) | Proposed |
| 019 | [019-feedback-contract-and-ownership.md](019-feedback-contract-and-ownership.md) | Feedback contract and ownership (caregiver feedback consolidation) | Proposed |
| 020 | [020-inference-state-validation.md](020-inference-state-validation.md) | Inference state validation (B5) before inferences are used | Proposed |

`scripts/ci-privilege-guard.sh` keys on full file names, so the duplicate numbers don't affect it.
