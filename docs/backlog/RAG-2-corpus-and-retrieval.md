# RAG-2: source evidence (Autism Speaks first): storage, ingestion and retrieval

**Decision record:** ADR-015. RAG only annotates; the BLM decides. **What the card shows:** RAG-1 (E1–E3).
**Spec:** `v1_intel` §7.1–§7.3, §7.6.

## Where it stands (checked 2026-10-27)
**RAG is built but not connected.** No caregiver sees any source evidence today:
- **The BLM never calls it.** Nothing outside `server/rag/` uses retrieval or annotation. The only code that checks the
  RAG flag is the feedback route.
- **There is nothing to retrieve.** The corpus is empty: `rag_sources` and `rag_chunks` have 0 rows in the local
  database.
- **There is no Autism Speaks content.** The written permission is not recorded (board row `P5.permission`), so
  nothing may be ingested. No ingest command is wired into `package.json` yet.
- **The flag is off.** `ragEvidence` is off in V1.0 (`release/v1.0.features.json`).

The owner decided on 2026-10-23 to wait: wiring and the card display (P5.6, P5.8) start when permission or the first
BCBA sign-off arrives. Until then the code below is tested on synthetic passages only.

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
