# AAC dual-run and decommission

## Exit criteria (before write cutover)

- `AAC_SERVICE_TOKEN` set to the same value on the monolith and aac-service. The monolith refuses to boot with `AAC_VIA_SERVICE` on without it; aac-service refuses to boot in production without it and rejects `/v1/*` calls lacking `X-Auxel-Service-Token`. The `/api/aac` proxy authenticates the session, authorizes the child (therapists read-only, audited), pins child-mode devices to their locked child, and only forwards `GET /v1/boards`, `GET|POST /v1/tablet-events` (boundary test: `server/routes/aacProxy.boundary.test.ts`).
- Dual-write ≥ 7 days (`AAC_SCHEMA_DUAL_WRITE=true`)
- Zero divergence ≥ 48h (`npm run check:aac-dual-write-consistency`)
- Production eval bars still met (`eval_tile_baseline.py` on a fresh holdout)
- Dashboards live (fallback rate, p99, ingest lag, tier integrity)
- Rollback tested: `VITE_AAC_VIA_SERVICE=false` / `AAC_VIA_SERVICE=false` and monolith tablet routes still registered

## Cutover flags

| Flag | Role |
|------|------|
| `AAC_SCHEMA_DUAL_WRITE` | Shadow writes to `aac.tablet_events` |
| `AAC_VIA_SERVICE` / `VITE_AAC_VIA_SERVICE` | Client + gateway use aac-service |
| `AAC_INFERENCE_ENABLED` | Confidence-gated reorder |
| `AAC_MONOLITH_TABLET_EVENTS` | Default on. Set `0` only after soak to stop monolith ingest/list |

## Decommission (operator, after soak)

Do **not** apply a drop of `public.tablet_events` until exit criteria pass.

1. Set `AAC_MONOLITH_TABLET_EVENTS=0`.
2. Confirm zero traffic on `POST /api/tablet/events`.
3. RFC + migration to drop `public.tablet_events` and unused monolith ingest.
4. Optional: enable `POST /v1/predict/symbols` canary; keep `rankAacShadowSlots` fallback.

Rollback: restore flags; monolith routes remain in the binary until the drop RFC.
