# RAG-2: source evidence (Autism Speaks first): storage, ingestion and retrieval

**Decision record:** ADR-015. RAG only annotates; the BLM decides. **What the card shows:** RAG-1 (E1–E3).
**Spec:** `v1_intel` §7.1–§7.3, §7.6.

## Where it stands (checked 2026-10-27; connected 2026-10-28, see the next section)
**On 2026-10-27, RAG was built but not connected.** No caregiver saw any source evidence:
- **The BLM never calls it.** Nothing outside `server/rag/` uses retrieval or annotation. The only code that checks the
  RAG flag is the feedback route.
- **There is nothing to retrieve.** The corpus is empty: `rag_sources` and `rag_chunks` have 0 rows in the local
  database.
- **There is no Autism Speaks content.** The written permission is not recorded (board row `P5.permission`), so
  nothing may be ingested. No ingest command is wired into `package.json` yet. (Update 2026-12-12: permission was
  granted on 2026-10-19 and is recorded in `docs/rag/permissions/autism-speaks.md`; no article is registered yet.)
- **The flag is off.** `ragEvidence` is off in V1.0 (`release/v1.0.features.json`).

The owner decided on 2026-10-23 to wait: wiring and the card display (P5.6, P5.8) start when permission or the first
BCBA sign-off arrives. Until then the code below is tested on synthetic passages only.

## Connected to the recommendations and the cards (P5.6, P5.8; 2026-10-28, owner)
The owner asked for RAG to reach the BLM's output, the recommendation cards and the other places that show ideas.
It is now wired, still behind the `ragEvidence` flag, which stays off in V1.0.

**Where it connects, and why there:**
- **The BLM itself does not read RAG.** ADR-015 says evidence annotates and never selects, and a guard test forbids
  `shared/behavior/**` from importing RAG. RAG therefore joins where the BLM's answer leaves the server: the
  `GET /api/behavior/recommendations` handler (RAG-1 §3).
- **The handler:**
  - with the flag on, it asks for passages for each recommended idea, using only the idea's id and the patterns
    behind it;
  - it annotates them with E1–E3 and adds one field, `evidence`;
  - `recommendations`, `patterns`, `suppressed`, `trace` and `metricsDigest` are unchanged with the flag on or off;
  - with the flag off, or if retrieval fails or runs out of time, `evidence` is absent and the response is exactly
    as before.
- **The index:** with a database, Postgres (`rag_chunks`); without one, an empty in-memory index, so every idea is E3.
- **The cards:** the Overview card and ABC Log's "Recommended next steps" show a "Sources" area per idea, set apart
  from the idea and its reason:
  - E1: the source title, section, a short excerpt and a link;
  - E2: the same, plus "Review this with a clinician before using it" and the passage's limitations;
  - E3: "No published source in AuXel's library covers this yet."

  With no `evidence` in the response, nothing is shown, so the cards look exactly as before.
- **Ingesting:** `npm run rag:ingest -- register|ingest|approve-tag|reject-tag|proposed ...` runs the offline tool.
- **The weights job** runs only with the flag on (board row D-21). With it off there are no passages, so nothing can
  be weighed.

**Found by the live check, and fixed:** every Postgres search failed with a SQL syntax error (a comma lost in
commit `0bab10a`). The fail-safe hid it: the response simply had no `evidence`. Only the in-memory index had tests.
`test/system/rag-evidence-index.system.test.ts` now runs the Postgres index itself and fails with the old query.

**How we know it works:**
- `server/routes/registerBehaviorRoutes.evidence.test.ts`: flag off, flag on with an empty library, E1 and E2 from a
  stub library, an index that fails, and one that can't be opened. It also checks that the client's schema keeps
  `evidence`. 5 mutations, all killed.
- `RecommendationCard.test.tsx` and `AbcLog.test.tsx`: what each rule shows, nothing without evidence, and a non-web
  address is never a link. 5 mutations, all killed.
- **Live, on the separate test environment:** a synthetic source with recorded permission, tags approved by a named
  reviewer. Overview and ABC Log show E1, E2 and E3. The six ideas and their order are the same as with the flag off.

**Still to do, and not done here:**
- **Autism Speaks content:** nothing may be ingested until the written permission is recorded (`P5.permission`).
  The demonstration uses a synthetic source with recorded permission, in the separate test database only.
- **Helpful / not helpful marks** on a shown passage (RAG-3), and accepting only a passage that was actually shown.
- **Turning the flag on in V1.0:** only after the §7.7 evaluation passes on permitted sources (A-15).

## How it is meant to work
- **One evidence record per passage** (`shared/rag/evidence.ts`): source, section, passage, topic, score, dates and
  limitations (§7.3).
- **Sources need permission and must be current** (`server/rag/sources.ts`):
  - every source records its licence, its permission (`granted`, `pending` or `refused`, with a reference), whose view
    it gives (organizational, professional or autistic-led), and a review-due date;
  - nothing is ingested or retrieved unless permission is `granted` and the review date hasn't passed.
- **Ingestion is offline** (`server/rag/ingest.ts`): a command-line tool, never a web route. It splits a permitted
  source's file into passages by heading. A person must approve each passage's tags before it can be retrieved.
- **Retrieval is deterministic** (`server/rag/retrieve.ts`):
  - **The question:** built only from BLM ids, meaning the suggestion and the patterns behind it. No child data or
    free text goes in.
  - **What matches:** approved tags on passages from permitted, current sources.
  - **The search words:** they come from `RETRIEVAL_VOCABULARY` in `server/rag/retrieve.ts`, a fixed professional
    wording per suggestion, and from the pattern labels. They do not come from the caregiver title. Caregiver copy was
    rewritten in plain words on 2026-10-27; the vocabulary keeps the earlier titles, so retrieval did not change.
    Ingestion proposes tags from the same vocabulary.
  - **Order:** fixed, so the same question always gets the same answer.
  - **Limits:** at most 3 passages per suggestion. It gets 300 ms; a timeout or error returns nothing, never a partial
    answer.
- **Annotation never changes the suggestions** (`shared/rag/annotate.ts`):
  - **E1:** the passages support the idea.
  - **E2:** a passage carries an approved caution for it.
  - **E3:** nothing approved matches.

  It never adds, removes, reorders or re-scores a suggestion.
- **Two indexes:** Postgres full-text search (`rag_chunks.tsv` plus tags), and an in-memory index with the same rules
  for tests.

## Rules
- **Kept apart from the BLM:** RAG code lives only in `shared/rag/`, `server/rag/` and `migrations/`. A test forbids
  `shared/behavior/**` from importing RAG.
- **Nothing leaves AuXel:** no external calls, no embeddings (A-11), and no source text sent out.
- **Child data:** the RAG tables hold no child or account ids. `evidence_feedback` is linked to a child and is
  deleted with the account.

## Caregiver feedback on passages (plan 5.F F-3)
- **The route:** `POST /api/behavior/evidence-feedback` with `{ childId, evidenceId, interventionId, helpful }`.
- **Who can mark:** only the child's caregiver. Therapists, other families and a locked tablet get 403.
- **Limits:** a household counts once per passage per week (a later mark replaces an earlier one), with at most 30
  marks a day (429). Synthetic test households get 202 and nothing is saved.
- **Weights:** a daily job scores each passage over 12 weeks as (helpful + 1) / (households + 2), only with at least
  10 households. A change of 0.3 or more is flagged for a clinician.
- **Ordering:** nothing uses the weights yet. When switched on, they may only reorder passages within one suggestion,
  never the suggestions themselves.

### RAG-F1: feedback is refused while RAG is off
- **The problem:** the route accepted marks even with RAG off. No screen shows passages then, so any mark was not a
  real judgement, yet it was saved and counted by the weights job.
- **The fix:** with `ragEvidence` off, the route answers `404 {"error":{"code":"FEATURE_DISABLED"}}`, like the other
  switched-off routes, and reads and writes nothing. With it on, nothing changes.
- **Still to do:** accepting only a passage that was actually shown needs RAG connected (P5.6) and shown on the card
  (P5.8). That check lands there.

**How we know it works:**
- **`server/routes/registerEvidenceFeedbackRoutes.test.ts`:** with the flag off, a valid mark gets 404 and nothing is
  stored. The existing cases run with the flag on.
- **Mutation check:** removing the check fails the test.

## Who does what
| Unit | Does |
|---|---|
| `shared/rag/evidence.ts` | The evidence record schemas |
| `shared/rag/annotate.ts` | E1–E3 |
| `shared/rag/tags.ts` | Tag kinds, checked against BLM ids |
| `migrations/081_rag.sql` | `rag_sources`, `rag_chunks`, `rag_chunk_tags` |
| `server/rag/sources.ts` | Permitted-and-current rule |
| `server/rag/evidenceIndex.ts` | Postgres and in-memory indexes |
| `server/rag/retrieve.ts` | Ids-only question, order, cap, time limit |
| `server/rag/ingest.ts` | Offline ingestion and tag approval |
| `server/rag/ragEnabled.ts` | The one reader of the `ragEvidence` flag |
| `migrations/085_rag_evidence_claims.sql` | Reviewed claims and their context, safety, and provenance fields |

## 4. Operator workflow

Run the CLI with `npm run rag:ingest -- <command> ...`. The source and tag workflow remains unchanged. For the
reviewed context layer:

1. Create a JSON claim file with `relationship`, `interventionId`, `claimText`, and any applicable `patternId`,
   `ageGroups`, `communicationMethods`, `limitations`, `safetyConsiderations`, or `contextualInformation`.
2. Run `propose-claim <evidenceId> <claim.json> <proposer>`. The proposer is recorded and cannot approve the same claim.
3. Compare the statement and metadata to the exact stored passage, then run
   `approve-claim <claimId> <role> <reviewer>` or `reject-claim <claimId> <role> <reviewer>`. Roles are
   `behavior_clinical`, `slp_aac`, or `multidisciplinary`; communication claims require the latter two.
   Use `proposed-claims` to see the review queue.
4. Set `RAG_EVIDENCE=1` in a deployed environment only after migrations 081 and 085 are applied and its corpus
   has passed the approved evaluation. Development enables the integration by default.
