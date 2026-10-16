-- Down migration for 076. Restoring the key fails if an audit row names a deleted account; that row
-- has to be resolved first (the up migration exists so such rows can be kept).
ALTER TABLE playtime_world_reset_audit
  ADD CONSTRAINT playtime_world_reset_audit_actor_user_id_fkey
  FOREIGN KEY (actor_user_id) REFERENCES users(id);
