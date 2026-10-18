-- Down migration for 081: removes the evidence corpus (source text, provenance and tag approvals), caregiver
-- marks on passages, and the computed weights.
DROP TABLE IF EXISTS evidence_weights;
DROP TABLE IF EXISTS evidence_feedback;
DROP TABLE IF EXISTS rag_chunk_tags;
DROP TABLE IF EXISTS rag_chunks;
DROP TABLE IF EXISTS rag_sources;
