-- V1-9 (docs/backlog/V1-9-tile-photo-icons.md): a caregiver's own photo or picture as a tile's icon.
-- One JPEG of at most 50 KB per child and tile; deleted with the child (FK cascade, and childDataTables.ts).
CREATE TABLE IF NOT EXISTS child_tile_icons (
  id SERIAL PRIMARY KEY,
  child_id INTEGER NOT NULL REFERENCES child_profiles(id) ON DELETE CASCADE,
  tile_id TEXT NOT NULL,
  mime TEXT NOT NULL DEFAULT 'image/jpeg',
  image BYTEA NOT NULL,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Separate statements so the check also lands on a table db:push created first; drop first to stay re-runnable.
ALTER TABLE child_tile_icons DROP CONSTRAINT IF EXISTS child_tile_icons_values_valid;
ALTER TABLE child_tile_icons ADD CONSTRAINT child_tile_icons_values_valid CHECK (
  tile_id ~ '^[a-z0-9][a-z0-9-]{0,79}$'
  AND mime = 'image/jpeg'
  AND octet_length(image) BETWEEN 4 AND 51200
  AND width BETWEEN 1 AND 512
  AND height BETWEEN 1 AND 512
  AND sha256 ~ '^[0-9a-f]{64}$'
);

CREATE UNIQUE INDEX IF NOT EXISTS child_tile_icons_child_tile_uniq ON child_tile_icons (child_id, tile_id);
CREATE INDEX IF NOT EXISTS child_tile_icons_child_id_idx ON child_tile_icons (child_id);
