-- playtime_world_reset_audit.actor_user_id keeps the actor's id but no foreign key, as
-- care_plan_replace_audit does: the actor is often not the child's owner (a linked therapist), so the
-- audit row must outlive that account and must not block its deletion (S3-3).
-- 073 created the key and is already applied; it can't change (scripts/migrate.sh refuses an edited
-- applied file), so it is dropped here. Both names: the SQL default and drizzle's.
ALTER TABLE playtime_world_reset_audit
  DROP CONSTRAINT IF EXISTS playtime_world_reset_audit_actor_user_id_fkey;
ALTER TABLE playtime_world_reset_audit
  DROP CONSTRAINT IF EXISTS playtime_world_reset_audit_actor_user_id_users_id_fk;
