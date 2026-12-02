-- 089 down: back to zone-less columns holding the UTC wall clock. Tables that do not exist (auth schema before 039,
-- or a db:push-only database) are skipped.
DO $$
DECLARE
  c record;
BEGIN
  FOR c IN SELECT * FROM (VALUES
    ('public', 'users', 'created_at'),
    ('public', 'sessions', 'created_at'),
    ('public', 'sessions', 'expires_at'),
    ('public', 'password_reset_tokens', 'created_at'),
    ('public', 'password_reset_tokens', 'expires_at'),
    ('public', 'session_logs', 'created_at'),
    ('public', 'care_plan_items', 'created_at'),
    ('public', 'care_plan_items', 'updated_at'),
    ('public', 'care_plan_items', 'review_date'),
    ('auth', 'users', 'created_at'),
    ('auth', 'sessions', 'created_at'),
    ('auth', 'sessions', 'expires_at')
  ) AS t(s, tbl, col) LOOP
    IF to_regclass(format('%I.%I', c.s, c.tbl)) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE %I.%I ALTER COLUMN %I TYPE timestamp USING %I AT TIME ZONE ''UTC''', c.s, c.tbl, c.col, c.col);
    END IF;
  END LOOP;
END
$$;
