-- Down migration for 081: removes the evidence corpus (source text, provenance and tag approvals).
DROP TABLE IF EXISTS rag_chunk_tags;
DROP TABLE IF EXISTS rag_chunks;
DROP TABLE IF EXISTS rag_sources;
