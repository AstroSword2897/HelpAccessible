# Behavior data retention gate

Behavior tables (`behavior_events`, `care_plan_items`, `outcome_snapshots`, `intervention_completions`, `care_plan_replace_audit`) are child behavioral/education records.

- Every read is child-scoped via `assertOwnsChild`.
- No cross-child list route exists for ABC data.

**No automated deletion is authorized until a named clinical reviewer and legal reviewer (person + date) are recorded in this file.** Use [`PHASE3_LEGAL_SIGNOFF_TEMPLATE.md`](PHASE3_LEGAL_SIGNOFF_TEMPLATE.md) for the sign-off workflow.

Clinical review: _not recorded_.
Legal review: _not recorded_.

## Questions for reviewers (no proposed values)

- Applicable record types and contexts (household beta vs school/clinic).
- Whether policy is fixed-duration, age-based, or table-specific.
- Minimum retention for treatment-record continuity (reviewer decides; engineering does not propose).
- Whether `care_plan_replace_audit` must outlive the care plan it audits / may ever be purged or is permanently audit-blocked.
- Caregiver deletion requests vs time-based purge (data-subject path, separate from retention schedule).
- Whether a caregiver-requested deletion may remove a safety audit trail.

## COPPA — deletion / data-subject rights

COPPA governs children's personal information and deletion obligations. It is **not** itself a universal behavioral-record retention schedule. Caregiver export and deletion APIs are separate from time-based retention purge.

## Time-based retention

Obligations depend on record type, jurisdiction, provider/educational context, contracts, and applicable law. Engineering supplies volume and growth data only as input to this review.

If reviewers choose an **age-based** policy, `child_profiles.date_of_birth` must be collected before purge authorization (`age_based_policy_requires_child_dob`).

## Appendix — engineering inputs only (for review, not a recommendation)

Run against staging or a read replica:

```bash
psql $DATABASE_URL -f scripts/profile-behavior-event-counts.sql
```

Table-size baseline: see weekly SQL in [`docs/DATA_RETENTION.md`](DATA_RETENTION.md).

Dry-run report (no deletes):

```bash
DATABASE_URL=... npx tsx scripts/retention-dry-run.ts
```
