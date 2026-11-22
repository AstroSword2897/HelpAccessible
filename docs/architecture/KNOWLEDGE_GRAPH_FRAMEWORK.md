# AuXel knowledge graph: suggested framework

| | |
|---|---|
| **Status** | **Proposed.** It needs owner approval. It would become ADR-018 and amend ADR-015 (RAG annotation) only to state the graph's authority limits. |
| **Basis** | Master audit `docs/audit/MASTER_AUDIT_2026-11.md` §5 and Part II.4 (EVD findings, spec §27) |
| **Date** | 2026-11-06 |

## 1. Purpose and boundary

The knowledge graph is a **traceability and navigation layer**. It connects what AuXel teaches and suggests to where the claims come from, who approved them, and what they are limited by.

**What it is for:**
1. **Claim traceability:**
   - *Evidence:* a sentence a caregiver sees → the reviewed claim → the source passage → the source → its permission record.
   - *Plan items:* a care-plan item → the rule that produced it → the pattern → the observations in the window → the evidence shown at adoption.
2. **Gap reports.** Find domains, support needs or BLM ideas that have no approved claim. These feed `docs/rag/evidence-gaps.md`.
3. **Navigation.** "Related topics" in a future caregiver library; links from an idea card to how-to and limitations content.
4. **Governance and audit.** Who approved a link, when, under which version, and what superseded it.

**What it must never do.** These are hard rules, enforced by §8:
- select, rank, gate, suppress or prioritise recommendations;
- create or modify patterns, inferences, confidence or severity;
- infer behavioural function, emotional state or clinical fit;
- override contraindications, sign-offs or the safety gate;
- auto-approve anything, or create edges from keyword or embedding similarity.

The BLM stays rule-governed (ADR-004, ADR-016). RAG stays annotation-only (ADR-015). The graph sits beside both, never upstream of a decision.

## 2. When to build it (gating conditions)

Build only when **all three** hold. Until then, the graph is deferred to P2 (REMAINING_WORK_PLAN):
1. The owner approves this framework as ADR-018.
2. **Approved content exists:**
   - at least one permitted source is ingested (EVD-01 is resolved);
   - reviewed claims exist (the A3 "support knowledge" workflow or equivalent).
   A graph over an empty corpus only adds cost.
3. **A concrete need is demonstrated:**
   - a traceability question the current tables can't answer in one query; or
   - a library navigation feature that is actually scheduled.

**Today these structures already behave like edges.** They are kept, and the graph references them rather than copying them:
- `rag_chunk_tags` (passage → BLM id, with approver);
- `PATTERN_INTERVENTION_MAP` and `INTERVENTION_STRATEGY_MAP` (code);
- `care_plan_items.sourcePatternId` / `sourceRuleId` / `rulesetVersion`.

## 3. Technology decision

| Option | Verdict | Reason |
|---|---|---|
| Dedicated graph database (Neo4j, Neptune) | **Rejected for now** | It adds a datastore, a backup and restore path, a deletion path (COPPA), auth, monitoring and a second consistency boundary. The query needs are a few fixed traversals of depth ≤ 6. |
| External knowledge-management tool (wiki, Notion) | Rejected as the system of record | No referential integrity to app records, no authorisation tied to the app, and it can't power in-app traceability. It is fine for drafting. |
| **Graph-shaped relational tables in the existing PostgreSQL** | **Chosen** | Foreign keys, transactions, existing migrations, backup, deletion and authorisation. Recursive CTEs cover the traversals. |
| Doing nothing | Valid until the gating conditions hold | — |

**Rule of thumb.** Revisit a graph database only if traversals routinely exceed depth 6, or measured p95 for the traceability queries exceeds 300 ms at realistic volume.

## 4. Data model

### 4.1 Nodes: a typed registry that points at existing records

Most node types already exist as relational records. The graph adds **one registry row per node** that references the real record, so there are no duplicated entities.

```sql
-- One row per graph node. Exactly one typed reference is set, which gives real foreign keys.
CREATE TABLE kg_nodes (
  id               BIGSERIAL PRIMARY KEY,
  node_type        TEXT NOT NULL CHECK (node_type IN (
                     'source','passage','claim','record','blm_pattern','blm_idea',
                     'domain','support_need','learning_objective','limitation','safety_constraint')),
  rag_source_id    INTEGER REFERENCES rag_sources(id),
  rag_chunk_id     INTEGER REFERENCES rag_chunks(id),
  claim_id         INTEGER REFERENCES kg_claims(id),
  record_id        INTEGER,                -- support_records(id) once A3 exists
  code_ref         TEXT,                   -- BLM pattern or intervention id (code-defined), validated by CI
  term_id          INTEGER REFERENCES kg_terms(id), -- domain / need / objective / limitation / constraint
  CONSTRAINT kg_nodes_one_ref CHECK (num_nonnulls(rag_source_id, rag_chunk_id, claim_id, record_id, code_ref, term_id) = 1),
  UNIQUE (node_type, rag_source_id, rag_chunk_id, claim_id, record_id, code_ref, term_id)
);
```

**Why typed reference columns rather than a polymorphic `(type, id)` pair.**
- Polymorphic references can't carry foreign keys, so a deleted or retired source would leave dangling edges.
- Typed columns plus `num_nonnulls(...) = 1` give database-enforced integrity.
- `code_ref` points at ids defined in code, which have no table. A CI test checks every `code_ref` against `patternTaxonomy.ts` and `interventionCatalog.ts`, the same way `check:blm-evidence` checks the evidence map.

**Small new tables, only where no record exists yet:**
- `kg_claims` (id, text, version, content_hash, owner, status);
- `kg_terms` (id, kind, label, definition, status) for Domain, SupportNeed, LearningObjective, Limitation and SafetyConstraint.

A term is promoted to its own table only when it is shared across records. For example, `limitations` stays a column on a record until two records share the same limitation.

### 4.2 Edges: append-only, justified and cited

```sql
CREATE TABLE kg_edges (
  id                 BIGSERIAL PRIMARY KEY,
  from_node          BIGINT NOT NULL REFERENCES kg_nodes(id),
  relation           TEXT   NOT NULL,
  to_node            BIGINT NOT NULL REFERENCES kg_nodes(id),
  justification      TEXT   NOT NULL CHECK (length(justification) >= 20),
  citation_chunk_id  INTEGER REFERENCES rag_chunks(id),       -- required for evidential relations (below)
  review_status      TEXT   NOT NULL CHECK (review_status IN ('draft','approved','retired')),
  approved_by        INTEGER REFERENCES users(id),             -- an authenticated reviewer, not free text (EVD-06)
  approved_at        TIMESTAMPTZ,
  created_by         INTEGER NOT NULL REFERENCES users(id),
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  supersedes_edge_id BIGINT REFERENCES kg_edges(id),
  retired_at         TIMESTAMPTZ,
  CHECK (from_node <> to_node),
  CHECK (review_status <> 'approved' OR (approved_by IS NOT NULL AND approved_at IS NOT NULL))
);
CREATE UNIQUE INDEX kg_edges_live_unique ON kg_edges(from_node, relation, to_node) WHERE retired_at IS NULL;
CREATE INDEX kg_edges_from ON kg_edges(from_node) WHERE retired_at IS NULL;
CREATE INDEX kg_edges_to   ON kg_edges(to_node)   WHERE retired_at IS NULL;
CREATE TABLE kg_allowed_relations (from_type TEXT, relation TEXT, to_type TEXT, evidential BOOLEAN,
                                   PRIMARY KEY (from_type, relation, to_type));
```

**History is append-only.** An edge is never updated in place. A change inserts a new edge with `supersedes_edge_id` and sets `retired_at` on the old one. This is the single answer to "versioning vs a mutable version column": immutable rows plus supersedes. There is no separate audit table and no `version` column.

**Integrity.** A trigger checks each new edge's `(from.node_type, relation, to.node_type)` against `kg_allowed_relations`. It also requires `citation_chunk_id` when the relation is evidential, and rejects edges that touch a retired node.

### 4.3 Relation semantics

| Relation | From → to | Evidential? | Meaning (displayed as) |
|---|---|---|---|
| `SOURCED_FROM` | passage → source | no | "is from" |
| `SUPPORTED_BY` | claim → passage | **yes** | "is supported by" (direct support) |
| `CONTEXTUALISED_BY` | claim → passage | **yes** | "background in" (contextual, not direct) |
| `LIMITED_BY` | claim / record / idea → limitation | yes | "has this limitation" |
| `CONTRADICTS` | claim → claim | **yes** | "conflicts with". Shown with both sides, never resolved silently (EVD-08) |
| `TEACHES` | record → learning_objective | no | "helps you learn" |
| `ADDRESSES` | record / idea → support_need | no | "is about" |
| `BELONGS_TO` | record / need → domain | no | "is part of" |
| `REQUIRES_REVIEW` | record / idea → safety_constraint | no | "involve a professional when…" |
| `DISCUSSED_WITH` | idea → record | no | "is discussed alongside". **Explicitly non-causal**; replaces "associated with" |
| `RELATED_TO` | record → record | no | "related topic" (navigation only) |

**Direction rule.** Edges point from the more specific item to the more general one, or from a claim to its support. Inverse views are produced by queries, never stored. **Cycles** are allowed only for `RELATED_TO` and `CONTRADICTS`. Traversals carry a visited set and a depth limit.

## 5. Provenance, lifecycle and deletion

- **Retirement cascades through queries, not deletes.**
  - If a source's permission is revoked or it expires (`rag_sources`), every node and edge reachable through `SOURCED_FROM` / `SUPPORTED_BY` is excluded from caregiver-facing queries at once (query-time filter). Rows stay for audit.
  - When a source edition changes, linked claims are flagged `needs_rereview` (driven by `content_hash`, EVD-04).
- **Re-review triggers** (from the A3 lifecycle):
  - a review date passing;
  - a source edition change;
  - permission revocation;
  - a reviewer's qualification lapsing;
  - a linked BLM idea being retired.
- **Child data.** The graph holds **no child data**; nodes are content, rules and terms. Child-specific traceability (a plan item → the evidence shown) lives in the per-child `plan_item_evidence_snapshot` (EVD-07). It is covered by account deletion and classified in `server/accountDeletion/childDataTables.ts`.

## 6. Authorisation

| Actor | Can |
|---|---|
| Caregiver | Read approved, in-date, permitted, caregiver-facing nodes and edges through the API. Read their own child's plan-item evidence snapshot. |
| Child session | Nothing. Refused by the child-mode allowlist. |
| Reviewer (authenticated, role-checked) | Create draft edges; approve within their role's domain; retire. Every action is attributable (`created_by`, `approved_by`). |
| Therapist | Read, like a caregiver, for linked children's snapshots. Audited (SEC-05). |
| Code in `shared/behavior/**`, the gate, cache or phase-3 loaders | Nothing. Enforced by §8. |

Writes go through a CLI (`npm run knowledge link|approve|retire`) or a reviewer-only route. **No edge is created automatically.**

## 7. Query surface

- **Traceability:** a recursive CTE from a claim or plan item, with depth ≤ 6, a visited-set check, and a filter on `retired_at IS NULL` and node status. Example target: "for this card sentence, list claim → passage → source → permission, with approvers and dates."
- **Gap report:** domains, needs and ideas with no inbound approved `SUPPORTED_BY` path. Output to `docs/rag/evidence-gaps.md`.
- **Navigation:** at most 5 `RELATED_TO` and `DISCUSSED_WITH` neighbours, ordered by a stable key (label, then id). Never by a score.
- **Proposed budgets** (to be measured): p95 < 300 ms per traceability query, < 100 ms per navigation query.

## 8. Isolation: how "never decides" is proven

1. **Import boundary (CI).**
   - Extend `scripts/ci-rag-isolation.sh`, hardened in this PR (F7), or add `ci-graph-isolation.sh`.
   - No runtime import of `server/knowledge/graph*` or any `kg_` SQL from `shared/behavior/**`, `shared/instructional-safety/**`, `server/behaviorGate.ts`, `server/behaviorPhase3.ts`, `server/behaviorPipelineCache.ts`, `server/crisisEngine.ts`, `server/journeyEngine.ts`, or the care-plan apply route.
   - It fails closed.
2. **Transitive check.** A dependency-cruiser (or madge) rule forbids any runtime path from those modules to the graph modules, which also catches indirect imports.
3. **Order-identity property test (INV-12).**
   - The recommendations response's BLM fields (patterns, inferences, recommendation ids and order, priorities, suppressions, gate decisions) are byte-identical with the graph empty, populated, or adversarial (for example a claim edge marked "contraindicated", or a `CONTRADICTS` edge against a recommended idea).
   - Reuses the pattern of the existing RAG on/off tests (EVD-S1).
4. **Schema test.** No graph table or column name appears in `interventionRules.ts`, `behaviorGate.ts` or the pipeline.
5. **Mutation check.** A deliberately injected re-order based on graph data must fail tests 1 and 3.

## 9. Delivery plan (once gated in)

| PR | Content | Tests |
|---|---|---|
| G0 | ADR-018 (this framework, approved); `docs/adr/README.md` index entry | — |
| G1 | Migration: `kg_terms`, `kg_claims`, `kg_nodes`, `kg_allowed_relations`, `kg_edges` and triggers; drizzle mirror (OBS-09 lesson) | Migration up/down, constraint tests (one-ref, allowed triple, evidential citation, retired endpoint) |
| G2 | CLI: link, approve, retire, gaps; reviewer auth | Approval requires an authenticated role; no auto-edges |
| G3 | Read API (caregiver and therapist), query filters, child-mode refusal | Cross-account, child-session refused, retired and revoked excluded |
| G4 | Isolation suite (§8) and CI wiring | Mutation check proves the suite bites |
| G5 | Gap report job and `evidence-gaps.md` output | Snapshot of the gap report on fixtures |
| G6 | `plan_item_evidence_snapshot` (EVD-07) and deletion classification | Deletion drift test passes |

**Operating cost:** no new service; a few tables and indexes; covered by the existing backup and restore drill.

## 10. Open decisions for the owner
1. Approve or amend this framework as ADR-018.
2. The trigger for building it: which traceability question or library feature justifies G1.
3. The reviewer roles allowed to approve each relation type, especially `CONTRADICTS`, `REQUIRES_REVIEW` and `LIMITED_BY`.
4. Whether therapists may read graph content beyond their linked child's snapshots.
