-- V1-9 (docs/backlog/V1-9-tile-photo-icons.md): a caregiver's own photo or picture as a tile's icon.
-- One JPEG of at most 50 KB per child and tile; deleted with the child (FK cascade, and childDataTables.ts).
-- V1-15 (docs/backlog/V1-15-typed-tiles.md): a typed tile (id custom-…) also stores its board and words.
CREATE TABLE IF NOT EXISTS child_tile_icons (
  id SERIAL PRIMARY KEY,
  child_id INTEGER NOT NULL REFERENCES child_profiles(id) ON DELETE CASCADE,
  tile_id TEXT NOT NULL,
  mime TEXT NOT NULL DEFAULT 'image/jpeg',
  image BYTEA NOT NULL,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  board_id TEXT,
  words TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- For a database that ran this file before V1-15.
ALTER TABLE child_tile_icons ADD COLUMN IF NOT EXISTS board_id TEXT;
ALTER TABLE child_tile_icons ADD COLUMN IF NOT EXISTS words TEXT;

-- Separate statements so the check also lands on a table db:push created first; drop first to stay re-runnable.
-- The IS NOT NULL tests matter: a check whose result is unknown (NULL) passes.
ALTER TABLE child_tile_icons DROP CONSTRAINT IF EXISTS child_tile_icons_values_valid;
ALTER TABLE child_tile_icons ADD CONSTRAINT child_tile_icons_values_valid CHECK (
  tile_id ~ '^[a-z0-9][a-z0-9-]{0,79}$'
  AND mime = 'image/jpeg'
  AND octet_length(image) BETWEEN 4 AND 51200
  AND width BETWEEN 1 AND 512
  AND height BETWEEN 1 AND 512
  AND sha256 ~ '^[0-9a-f]{64}$'
  AND (
    (tile_id ~ '^custom-[0-9a-f]{32}$' AND board_id IS NOT NULL AND words IS NOT NULL
     AND board_id ~ '^[a-z0-9-]{1,40}$' AND char_length(words) BETWEEN 1 AND 60)
    OR (tile_id !~ '^custom-' AND board_id IS NULL AND words IS NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS child_tile_icons_child_tile_uniq ON child_tile_icons (child_id, tile_id);
CREATE INDEX IF NOT EXISTS child_tile_icons_child_id_idx ON child_tile_icons (child_id);
