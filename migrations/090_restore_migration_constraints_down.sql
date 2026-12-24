-- F-24: undo 090. Drops each constraint 090 added and puts back each CHECK it widened, read from the
-- 'F-24 090: ...' comments 090 wrote. Constraints that existed before 090 are not touched.
DO $f24down$
DECLARE
  r record;
  old_def text;
BEGIN
  FOR r IN
    SELECT c.conrelid::regclass::text AS tbl, c.conname, d.description
    FROM pg_constraint c
    JOIN pg_description d ON d.objoid = c.oid AND d.classoid = 'pg_constraint'::regclass
    WHERE d.description LIKE 'F-24 090: %'
    ORDER BY 1, 2
  LOOP
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', r.tbl, r.conname);
    IF r.description LIKE 'F-24 090: widened from %' THEN
      old_def := substr(r.description, length('F-24 090: widened from ') + 1);
      BEGIN
        EXECUTE format('ALTER TABLE %s ADD CONSTRAINT %I %s', r.tbl, r.conname, old_def);
      EXCEPTION WHEN check_violation THEN
        EXECUTE format('ALTER TABLE %s ADD CONSTRAINT %I %s NOT VALID', r.tbl, r.conname, old_def);
        RAISE NOTICE 'F-24 090 down: %.% restored NOT VALID: rows written since 090 violate the narrow check', r.tbl, r.conname;
      END;
    END IF;
  END LOOP;
END
$f24down$;
