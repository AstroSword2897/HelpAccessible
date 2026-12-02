-- 089: every timestamp carries its time zone (docs/TIMESTAMPS_WITH_TIME_ZONE.md).
-- Each listed column was `timestamp without time zone`; production stored UTC in it (Drizzle writes UTC, and the app
-- and database run in UTC), so the stored value is read as UTC. A column is converted only while it is still
-- zone-less: re-running this, or running it after db:push created the column as timestamptz, changes nothing.
-- On a database whose TimeZone is not UTC, DEFAULT now() values were stored in that zone: check SHOW TimeZone first.

CREATE OR REPLACE FUNCTION pg_temp.timestamp_to_utc_tz(p_schema text, p_table text, p_column text) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  rel regclass := to_regclass(format('%I.%I', p_schema, p_table));
BEGIN
  IF rel IS NULL THEN
    RETURN;
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_attribute
    WHERE attrelid = rel AND attname = p_column AND atttypid = 'timestamp'::regtype AND NOT attisdropped
  ) THEN
    EXECUTE format('ALTER TABLE %s ALTER COLUMN %I TYPE timestamptz USING %I AT TIME ZONE ''UTC''', rel, p_column, p_column);
  END IF;
END
$$;

DO $$
BEGIN
  PERFORM pg_temp.timestamp_to_utc_tz('public', 'users', 'created_at');
  PERFORM pg_temp.timestamp_to_utc_tz('public', 'sessions', 'created_at');
  PERFORM pg_temp.timestamp_to_utc_tz('public', 'sessions', 'expires_at');
  PERFORM pg_temp.timestamp_to_utc_tz('public', 'password_reset_tokens', 'created_at');
  PERFORM pg_temp.timestamp_to_utc_tz('public', 'password_reset_tokens', 'expires_at');
  PERFORM pg_temp.timestamp_to_utc_tz('public', 'session_logs', 'created_at');
  PERFORM pg_temp.timestamp_to_utc_tz('public', 'care_plan_items', 'created_at');
  PERFORM pg_temp.timestamp_to_utc_tz('public', 'care_plan_items', 'updated_at');
  PERFORM pg_temp.timestamp_to_utc_tz('public', 'care_plan_items', 'review_date');
  PERFORM pg_temp.timestamp_to_utc_tz('auth', 'users', 'created_at');
  PERFORM pg_temp.timestamp_to_utc_tz('auth', 'sessions', 'created_at');
  PERFORM pg_temp.timestamp_to_utc_tz('auth', 'sessions', 'expires_at');
END
$$;
