# AAC dual-run and decommission

## Exit criteria (before write cutover)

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

## Public edge (AuthZ)

`aac-service` native `/v1/*` has **no user session**. Caddy must send `/api/aac/*` to Node (`registerAacProxyRoutes`) so `requireAuth` + `assertChildAccess` run before `fetch`. Do not `reverse_proxy` `/api/aac/*` to `:4002`. Loopback `:4002` remains a sidecar trust boundary (not a public child API).
