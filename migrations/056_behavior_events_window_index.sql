-- 056: Composite index for window-bounded behavior event queries.
-- Production: run CREATE INDEX CONCURRENTLY via deploy/runbooks/behavior-migration-056.md
-- (this file uses IF NOT EXISTS for local/dev migrate tools that cannot CONCURRENTLY).
CREATE INDEX IF NOT EXISTS idx_behavior_events_child_occurred_id
  ON behavior_events (child_id, occurred_at DESC, id DESC);
