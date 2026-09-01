-- 057: Atomic care-plan replace audit trail (item snapshots)
CREATE TABLE IF NOT EXISTS care_plan_replace_audit (
  id SERIAL PRIMARY KEY,
  child_id INTEGER NOT NULL,
  actor_user_id INTEGER NOT NULL,
  replaced_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  prior_item_count INTEGER NOT NULL,
  new_item_count INTEGER NOT NULL,
  prior_items_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  new_items_json JSONB NOT NULL DEFAULT '[]'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_cpra_child_replaced ON care_plan_replace_audit (child_id, replaced_at DESC);
