# Assessment psychometrics rollback

## Fast path (no data migration)

1. Set `ASSESSMENT_ITEM_CAPTURE=0`, `ASSESSMENT_RASCH_SHADOW=0`, `ASSESSMENT_CAT_SHADOW=0`, `ASSESSMENT_ADAPTIVE_SCORING=0`.
2. Restart app processes.
3. Client continues to receive only `domain_scores` / `support_level` (Invariant A).

## Shadow table

Truncating `assessment.shadow_scores` is **safe** — it is never served on skill-assessment routes (Invariant A).

```sql
TRUNCATE assessment.shadow_scores;
```

## Full schema rollback (064)

Only when intentionally removing Phase 1 objects:

```bash
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f migrations/064_assessment_item_versioning_down.sql
```

Then re-apply up if needed. Item-level responses are deleted with the table; aggregates on `skill_assessments` remain.
