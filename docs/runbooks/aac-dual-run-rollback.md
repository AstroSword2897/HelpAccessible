# AAC dual-run rollback checklist (P4a)

Commands from [`AAC_DUAL_RUN.md`](../AAC_DUAL_RUN.md). Engineer-owned template — do not fabricate soak outcomes.

## Consistency check

```bash
npm run check:aac-dual-write-consistency
# Expected: exit 0, 0 defects when DATABASE_URL points at dual-write DB
# If DATABASE_URL unavailable:
#   DATABASE_URL=unavailable
#   owner=platform-ops
#   next_action=provide staging/prod read URL for consistency script
```

## Rollback (flags)

1. Set `VITE_AAC_VIA_SERVICE=false` / unset client flag.
2. Set `AAC_VIA_SERVICE=false` / `0` on gateway.
3. Confirm monolith `POST /api/tablet/events` still registered and accepting traffic.
4. Optionally leave `AAC_SCHEMA_DUAL_WRITE` on until divergence investigation completes.

## Required dashboards (names; URLs TBD ops)

1. AAC fallback rate  
2. AAC p99 latency  
3. Ingest lag  
4. Tier integrity  

## Ticket annotation

- AUX-70–76: `CODE_READY` when automation/docs exist  
- AUX-77: `OPS_GATED` until full AAC_DUAL_RUN exit criteria with E4/E5 evidence — **never** mark Done in P4a  

## Evidence template (operator fills)

| Field | Value |
|-------|-------|
| consistency_run_at | |
| defects | |
| dual_write_enabled_at | |
| rollback_test_at | |
| dashboard_urls | |
| eval_status | `NO_BASELINE` \| measured bars |
