# Master audit: structured plan for the remaining work

This plan structures what is left of the master-audit specification. It covers spec Parts I–IX, workstreams A–P and the test requirements of §§60–61. It also places every audit finding that `docs/audit/MASTER_AUDIT_FIXES.md` does **not** fix.

- **Finding IDs** refer to `docs/audit/MASTER_AUDIT_2026-11.md` (revision `aff2104`).
- **Truncated specification:** the specification as received was cut off in §61 (end-to-end tests). Any later sections (deliverable format and so on) are unknown, and should be added to this plan when supplied.

**How to read the task tables.**
- Each row is one PR-sized package.
- **Decision** names who must decide before code:
  - **O** = owner;
  - **C** = clinical reviewer;
  - **L** = legal or privacy counsel;
  - **—** = none.
- **Wall** = the change touches files behind the BLM wall, so it needs a ruleset bump, a wall-exception entry with owner `approvedBy`, and a sign-off packet.
- Every package follows the repo workflow: document before code, a branch created with `--no-track`, a PR into `main`, and tests that fail on the old code and are mutation-checked.

---

## 1. Status by workstream (spec Part VIII)

| WS | Area | Status at aff2104 + this PR | Main remaining packages |
|---|---|---|---|
| A | Repository baseline and integrity | Baseline recorded (§10 of the audit). A token is committed (SEC-01); a venv and a zip are committed (REPO-01) | P0-1, P1-31 |
| B | Architecture and system mapping | Map, trust boundaries and 7 traces done (Part II.8). Docs partly stale | P1-29, P1-30 |
| C | Product requirements and feature completeness | Conformance matrix 140 rows short (PRD-01). V1 records lack proof (PRD-04) | P1-28 |
| D | Safety engineering | SOS loss fixed (F1); tablet false-assurance logic fixed (F2). No hazard analysis or safety case | P0-4, P1-1..P1-5 |
| E | BLM | Measurement stack #273–#276 open. Decision-path and journey defects open | P0-2, P0-3, P0-5..P0-7, P1-6..P1-14 |
| F | Evidence, RAG, knowledge graph, curriculum | Architecture sound. No permitted content. RAG guard hardened (F7). Graph framework proposed | P1-15..P1-18, P2-2, P2-3 |
| G | Observation and event architecture | Ingest idempotent. Validation, correction and Playtime isolation gaps | P1-19..P1-23 |
| H | Security | Authorisation strong. Audit logging (F4) and log/error leaks (F5, F6) fixed. Child-mode exit and dependencies open | P0-1, P1-24, P1-25 |
| I | Privacy and child-data governance | No consent, no retention enforcement | P0-8, P1-26 |
| J | API and database | Apply contract fixed (F3). Schema dual source, validation | P1-19, P1-22 |
| K | iOS frontend and accessibility | Talk independence holds. No offline cold start, no axe, contrast fails | P1-27, P1-32 |
| L | Testing and quality | Strong suite. Specific weak tests; no a11y or e2e closed loop | §3 below |
| M | Performance and reliability | Shutdown and caching sound. Crisis evaluation not drained | P1-33 |
| N | DevOps and release | No staging, no enforceable gates, synthetics red | P0-9, P1-34, P1-35 |
| O | Documentation and developer experience | Core docs corrected (F10); ADRs indexed | P1-29 |
| P | Pilot readiness | No protocol | P1-36 |

## 2. Work packages

### P0: before any real family uses the app

| ID | Package | Findings | Decision | Wall | Acceptance |
|---|---|---|---|---|---|
| P0-1 | **Revoke the GitHub token** in `Community-Buddy (1).zip`. Then remove the archive from the tree and history, and add archive scanning to gitleaks/CI. | SEC-01, REPO-01 | O (revoke; per-file deletion approval) | — | Token revoked (owner confirms); file gone from `HEAD`; history rewrite or rotation recorded; CI scans archives |
| P0-2 | **Merge the BLM measurement stack** #273 → #274 → #275 → #276 after the owner fills `approvedBy` per ruleset. | BLM-P-01/02/03/05/07, BLM-P-09 (R2), BLM-P-10 (part), BLM-D-07, BLM-D-10, OBS-03 (part), OBS-05, UX-04, UX-05 | O | Wall | Wall guards green; full suite green |
| P0-3 | **Lesson-completion units.** Count lesson starts (first prompt only) against lesson completions. Revisit M9: its copy describes the wrong counts. Treat historic per-prompt starts as unknown or recompute them. | OBS-01 | O, C | Wall-adjacent (ruleset bump) | One finished 3-prompt lesson does **not** fire `HIGH_PROMPT_DEPENDENCY`; regression test; mutation-checked |
| P0-4 | **Safety-tile and SOS wording.** Replace "Help is on the way" with factual copy. Review the new "Still sending" (F2) and "suggestions were updated" (F3) messages. **Decided 2026-12-01** (owner): "Message sent. Your message was recorded for your grown-up." / "…is already recorded…"; docs/crisis/CRISIS_BANNER_V1.md. F3's message is not covered by that decision. | SAF-02 | O | — | Copy approved; banned-copy list updated |
| P0-5 | **"Your goal" / "Going well" only for plan items.** `outcomeCalibration` checks the care plan before "practising". Done-without-plan gets its own neutral state. Fix the test that asserts the wrong label. | UX-01, BLM-D-08 | O | Wall (`engine/outcomeCalibration.ts`) | A Done tap on a non-plan idea never shows "Your goal" or "Going well" |
| P0-6 | **Apply snapshot records shown, allowed and refused ids separately.** Crisis `recommendation_neglect` and rule effectiveness consider only adopted items. | BLM-D-02 | O | Snapshot route: no. Neglect logic: Wall (`crisisEngine.ts`) | An idea the parent never saw can't count as neglected |
| P0-7 | **Journey path.** Decide whether the function hypotheses (escape/attention), R5 "reinforcer satiation" and the journey next-steps ship in V1. If yes: through the sign-off gate and the profile-completeness gate. If no: remove them from caregiver output. | BLM-P-04, BLM-D-05, BLM-P-08 | O, C | Wall (`journeyEngine.ts`) | No function or motivation claim reaches caregivers without sign-off |
| P0-8 | **Parental consent and retention.** A verifiable parental consent flow and a versioned consent record, enforced on the server. Retention periods per data category, with a scheduled purge (set `purge_authorized` through a governed process). | PRV-01, PRV-02 | L, O | — | Counsel sign-off; consent required server-side before a child profile exists; purge job runs in staging with a recorded dry run |
| P0-9 | **Enforceable merge gates.** GitHub plan upgrade or an equivalent server-side control. Required checks: CI, wall guards, banned-copy. | OPS-01, SAF-05 | O | — | A direct push to `main` is refused; CODEOWNERS review is enforced |
| P0-10 | **Registry honesty.** Resolve the strategy-registry "approved by Dr. Alex Chen / Jordan Lee" rows (evidence, or revert to unreviewed). Remove or make true the "our clinical team" copy. | SAF-03, PRD-02 | O, C | — | Every `approved` row has filed evidence, or the row is marked unreviewed |
| P0-11 | **Assessment framing.** Remove the DSM-style "Level 1/2/3" tiers or reframe them with a not-a-diagnosis / not-validated notice. Rename the "Diagnose" nav item. | UX-02, PRD-03, UX-11 (part) | O, C | — | No diagnostic-severity wording on caregiver surfaces; banned-copy rule |

### P1: before a supervised pilot

**Safety and clinical governance**

| ID | Package | Findings | Decision | Wall |
|---|---|---|---|---|
| P1-1 | Hazard analysis, safety case, safety risk register, intended-use statement, FDA CDS positioning; release gate for SOS and safety-tile reliability | SAF-10 | O, L | — |
| P1-2 | Sign-off reconciliation: fix the `check:blm-evidence` 20 problems, correct the evidence-map strengths (EVD-02) before BCBA review, run the check in CI | SAF-04, OPS-04, EVD-02 | C | — |
| P1-3 | Adverse-signal and `clinicianReviewRequired` routing: decide who sees them and build it | SAF-08 | O, C | Wall |
| P1-4 | Sign-off coverage for crisis-driving patterns and neglect snapshots; unify the gate's production test with the server's | SAF-06, SAF-09 | O | Wall (`crisisEngine.ts`) |
| P1-5 | Record retroactive owner approval (or revert) for the walled changes in `blm-ruleset-2` | SAF-07 | O | Wall |

**BLM decisions and measurement (after P0-2)**

| ID | Package | Findings | Decision | Wall |
|---|---|---|---|---|
| P1-6 | Apply the 6-item limit **after** the gate; record limit drops as `limit` suppressions | BLM-D-03, BLM-P-13 | — | Wall |
| P1-7 | Gate semantics: any vs all signed pairs | BLM-D-04 | O, C | — |
| P1-8 | Cooldown scope (per intervention vs per rule); fix the toast promise | BLM-D-06 (H-3) | O | Wall |
| P1-9 | Intervention-level `blockedWhenPatterns`, plus a map lint test | BLM-D-11 | — | Wall |
| P1-10 | Completion association (link completion → plan item; per-attempt idempotency) | BLM-D-12 | — | — |
| P1-11 | Catalogue `kind` field (strategy / accommodation / communication / activity / formal intervention) | BLM-D-13 | C | Wall |
| P1-12 | Single matcher implementation (remove legacy copies; title and order in the equivalence test) | BLM-P-08, BLM-D-18 | — | Wall |
| P1-13 | `HIGH_CONTEXT_TAG_LOAD` self-fulfilment; taps-per-day denominator; unnormalised profile triggers; unused or misleading inputs | BLM-P-06, BLM-P-11, BLM-P-12, BLM-P-14 | C | Wall-adjacent |
| P1-14 | Inference clean-up: R3 (prompt level), R5 wording or removal, R6/R7 reachability; correct the BLM docs on windows and paths | BLM-P-09, BLM-P-15, OBS-11 | C | — |

**Evidence and RAG**

| ID | Package | Findings | Decision |
|---|---|---|---|
| P1-15 | File the Autism Speaks permission record (scope, attribution, review date). Ingest the first permitted source. Build `scripts/rag-eval.ts` and the scenarios | EVD-01 | O |
| P1-16 | Content-hash evidence ids or source versions; permission-change audit; `retire` command | EVD-04 | — |
| P1-17 | Citation completeness (publication date, limitations); policy-conformant card heading; authenticated approvals | EVD-05, EVD-06, EVD-10 | — |
| P1-18 | Conflict detection; mark unused paths post-V1 | EVD-08, EVD-09 (rest) | — |

**Observation and data**

| ID | Package | Findings | Decision |
|---|---|---|---|
| P1-19 | Validation at the boundary: severity enum, tablet `eventType` allowlist, `occurredAt` bounds against `received_at`, DB CHECKs | OBS-07 | — |
| P1-20 | Persist ABC duration, familiarity and `analysisPeriod` in the DB path (parity with memory storage) | OBS-02 | — |
| P1-21 | Caregiver correction and deletion of ABC and tablet entries; ABC create idempotency key | OBS-06 | O |
| P1-22 | One schema source of truth (drizzle mirrors the migration FKs and indexes, or retire `db:push` for new DBs); per-child `client_event_id` key; session and lesson ids | OBS-09, OBS-12 | — |
| P1-23 | **Playtime isolation by data flow:** decide whether lessons and the galaxy count as Playtime, then filter at the loader with a data-flow test (not a path guard). ABC model: operational severity definitions, reporter, confidence, UI tags aligned with BLM intensity tags, `consequence` use | OBS-10, OBS-08, OBS-04 (rest) | O, C |

**Security and privacy**

| ID | Package | Findings | Decision |
|---|---|---|---|
| P1-24 | Child-mode exit default (PIN on by default?); refuse login inside child mode | SEC-03, SEC-04 | O |
| P1-25 | Dependency burn-down (24 production advisories), `pip-audit` and lockfiles, untrack the committed venv; refuse synthetics routes in production unless a staging marker is set | SEC-06, SEC-08, REPO-01 | — (SEC-08: O) |
| P1-26 | Logs and traces: scrub `childId` from trace URLs, set Loki retention, handle deletion. `mlplatform` deletability; ETL raw ids; deletion while `AAC_VIA_SERVICE` is on; full parent export; single-child deletion; egress allowlist (Resend, reCAPTCHA, Mailgun) and a `check:egress` run on staging traffic; caregiver-visible therapist access log (extends F4) | PRV-03..06, SEC-05 (rest) | L, O |

**Experience, documentation and operations**

| ID | Package | Findings | Decision |
|---|---|---|---|
| P1-27 | Overview: error states, feedback beyond "Done" (barriers, partial, child response), consolidate the three advice surfaces (remove the "aim for 2–3 Talk uses" data-contaminating advice); assessment "not observed" option and normative items; clinician view oversight actions | UX-06, UX-07, UX-09, UX-10, BLM-D-08 (rest) | O, C |
| P1-28 | Conformance matrix: 140 rows, V1-critical first; release records with proof | PRD-01, PRD-04 | — |
| P1-29 | Remaining doc corrections (ARCHITECTURE_NOTES service storage and outbox claims) and a doc-freshness check; ADR-014 vs practice; renumber duplicate ADRs | DOC-01 (rest), OPS-03 | O (ADR-014) |
| P1-30 | `ASSESSMENT_VIA_SERVICE` refused until the service has a durable store | ARC-01 | — |
| P1-31 | Unused-import and dead-code cleanup (1,695 lint errors); knip in devDependencies | ARC-03 | — |
| P1-32 | Offline cold start for Talk (Capacitor shell or service worker); axe in RTL tests; primary colour contrast; 44 px tabs; reduced-motion parallax; "Yes" in the always-on row and the adult ICU board default (SLP) | UX-08, UX-11, TST-01, UX-13 | O, C (SLP) |
| P1-33 | Await in-flight crisis evaluations on shutdown, or a durable evaluate outbox; `Promise.all` for independent loader reads | PRF-01, PRF-02 | — |
| P1-34 | **Staging environment**, infrastructure as code, image registry with recorded digests; synthetics secrets so the 15-minute run goes green | OPS-02 | O |
| P1-35 | Pin images by digest and actions by SHA; signing | OPS-05 | — |
| P1-36 | **Pilot protocol:** objectives, inclusion and exclusion, consent and ethics route, onboarding, support, incident response, feedback, usability, success metrics, stop conditions, post-pilot review | PIL-01 | O, L |

### P2: after the pilot

| ID | Package | Notes |
|---|---|---|
| P2-1 | Confidence calibration from pilot data (BLM-P-10) | Needs consented outcome data |
| P2-2 | Caregiver learning curriculum (spec §28), using the module structure proposed in Part II.4 | Needs reviewed content; lesson completion never counts as child progress |
| P2-3 | Knowledge graph G0–G6 per `docs/architecture/KNOWLEDGE_GRAPH_FRAMEWORK.md` | Gated on approved content and a demonstrated need |
| P2-4 | ML only via the ADR-004 `source:"ml"` gate, shadow first | `docs/ML_TARGET_PLAN.md` |
| P2-5 | Matcher and route-file consolidation beyond P1-12 and P1-31 | — |

## 3. Test requirements (spec §§60–61), mapped to packages

| Spec test group | Status at aff2104 + this PR | Added by |
|---|---|---|
| Pattern tests: insufficient samples, missing data, duplicates, boundary thresholds, window boundaries, out-of-order, invalid values | Partial; sufficiency and windows in #273–#276 | P0-2, P0-3, P1-13, P1-19 |
| Inference tests: reachability, missing inputs, no causal claims | R1 and R2 in the stack; R3, R5, R6/R7 open | P0-2, P1-14 |
| Recommendation tests: eligibility, sign-off, contraindications, cooldowns, duplicates, cross-pattern suppression, ranking, tie-break, limits, suppression explanations | Contraindications and determinism strong; limit-before-gate and any-vs-all open | P1-6..P1-9 |
| Outcome tests: completion ≠ effectiveness; feedback association; missing feedback ≠ negative | "Going well" label wrong (UX-01) | P0-5, P1-10, P1-27 |
| Isolation tests: RAG, graph, Playtime, Talk, crisis, ML | RAG strong (F7 hardens CI); Playtime path-only; graph n/a | P1-23, P2-3 (§8 of the framework) |
| Integration tests: ingestion → UI, every BLM entry point, cache and non-cache, persistence, client/server consistency, feedback and review | Closed-loop system test mocks crisis and adaptive (TST-02) | New package **P1-37**: one end-to-end system test booting `registerRoutes` with real crisis evaluation, plus contract enumeration |
| §61 end-to-end journeys (a caregiver logs an observation → the app recommends → …; the text was cut off here) | Synthetics exist but are red (no staging; locator bug fixed in F8) | P1-34 (staging) + **P1-38**: e2e journeys for observation → recommendation → adoption → feedback, SOS, safety tile, child-mode exit, deletion |
| Accessibility tests | None automated | P1-32 |
| Security tests | 17 cross-account files, 137 handlers auth-gated | P1-24, P1-26 |

## 4. Suggested order

1. **Immediately:** P0-1 (owner revokes), P0-9, P0-2.
2. **Then, in parallel:**
   - **Engineering track:** P0-3, P0-5, P0-6, P0-7.
   - **Legal track:** P0-8.
   - **Copy track:** P0-4, P0-10, P0-11.
3. **P1 by theme:**
   - safety governance first (P1-1..P1-5);
   - staging next (P1-34), since many verifications depend on it;
   - then BLM, data, privacy and experience;
   - the pilot protocol (P1-36) last, once its inputs exist.
4. **P2** only after pilot exit criteria are met.
