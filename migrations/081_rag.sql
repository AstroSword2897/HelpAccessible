-- Plan Part 5 / RAG-2 (ADR-015): the evidence corpus. Extractive Postgres full-text search plus human-approved
-- tags; no embeddings. These tables hold source text and its provenance, never child or account data.

-- Every source, with its licence and whether AuXel has permission to use it. Nothing is ingested or retrieved
-- unless permission_status is 'granted' and review_due has not passed.
CREATE TABLE IF NOT EXISTS rag_sources (
  source_id          TEXT PRIMARY KEY,
  title              TEXT NOT NULL,
  publisher          TEXT NOT NULL,
  url                TEXT,
  licence            TEXT NOT NULL,
  permission_status  TEXT NOT NULL DEFAULT 'pending',
  permission_ref     TEXT,
  perspective        TEXT NOT NULL,
  review_due         DATE NOT NULL,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT rag_sources_permission_status CHECK (permission_status IN ('granted', 'pending', 'refused')),
  CONSTRAINT rag_sources_granted_has_ref CHECK (permission_status <> 'granted' OR permission_ref IS NOT NULL),
  CONSTRAINT rag_sources_perspective CHECK (perspective IN ('organizational', 'professional', 'autistic_led'))
);

-- Passages: original source text (a licensed excerpt), one per section.
CREATE TABLE IF NOT EXISTS rag_chunks (
  id                 SERIAL PRIMARY KEY,
  evidence_id        TEXT NOT NULL,
  source_id          TEXT NOT NULL REFERENCES rag_sources(source_id) ON DELETE CASCADE,
  section            TEXT,
  passage            TEXT NOT NULL,
  source_url         TEXT,
  publication_date   DATE,
  limitations        TEXT,
  ingested_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  tsv                TSVECTOR GENERATED ALWAYS AS (to_tsvector('english', coalesce(section, '') || ' ' || passage)) STORED
);
CREATE UNIQUE INDEX IF NOT EXISTS rag_chunks_evidence_id ON rag_chunks (evidence_id);
CREATE INDEX IF NOT EXISTS rag_chunks_tsv ON rag_chunks USING GIN (tsv);

-- Tags tie a passage to a BLM id. A tag is retrievable only once a person has approved it.
CREATE TABLE IF NOT EXISTS rag_chunk_tags (
  id           SERIAL PRIMARY KEY,
  chunk_id     INTEGER NOT NULL REFERENCES rag_chunks(id) ON DELETE CASCADE,
  kind         TEXT NOT NULL,
  value        TEXT NOT NULL,
  status       TEXT NOT NULL DEFAULT 'proposed',
  approved_by  TEXT,
  approved_on  DATE,
  CONSTRAINT rag_chunk_tags_kind CHECK (kind IN ('intervention', 'pattern', 'caution', 'barriers', 'caregiver_tips')),
  CONSTRAINT rag_chunk_tags_status CHECK (status IN ('proposed', 'approved', 'rejected')),
  CONSTRAINT rag_chunk_tags_approved_by CHECK (status <> 'approved' OR (approved_by IS NOT NULL AND approved_on IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS rag_chunk_tags_unique ON rag_chunk_tags (chunk_id, kind, value);
CREATE INDEX IF NOT EXISTS rag_chunk_tags_lookup ON rag_chunk_tags (kind, value) WHERE status = 'approved';

-- Plan 5.F F-3: caregiver marks on passages. Child-linked (deleted with the account). One household counts once
-- per passage per week: a later mark that week replaces the earlier one.
CREATE TABLE IF NOT EXISTS evidence_feedback (
  id               SERIAL PRIMARY KEY,
  child_id         INTEGER NOT NULL REFERENCES child_profiles(id) ON DELETE CASCADE,
  household_id     INTEGER NOT NULL,
  evidence_id      TEXT NOT NULL,
  intervention_id  TEXT NOT NULL,
  helpful          BOOLEAN NOT NULL,
  week_start       DATE NOT NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS evidence_feedback_household_week
  ON evidence_feedback (household_id, evidence_id, intervention_id, week_start);
CREATE INDEX IF NOT EXISTS evidence_feedback_household_created ON evidence_feedback (household_id, created_at);

-- Plan 5.F F-3: versioned, smoothed passage weights (aggregate, no ids). Computed in shadow: nothing reads them
-- for ordering until the owner switches them on after review.
CREATE TABLE IF NOT EXISTS evidence_weights (
  version          INTEGER NOT NULL,
  intervention_id  TEXT NOT NULL,
  evidence_id      TEXT NOT NULL,
  score            DOUBLE PRECISION NOT NULL,
  households       INTEGER NOT NULL,
  swing_review     BOOLEAN NOT NULL DEFAULT FALSE,
  computed_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (version, intervention_id, evidence_id)
);
