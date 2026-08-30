# ADR 007: Inference-service reader of `mlplatform`

**Status:** Accepted  
**Date:** 2026-08-29  
**Deciders:** Architecture / Security  

## Context

inference-service (port 4003) loads tile-baseline artifacts and may SELECT feature rows for readiness. The warehouse is owned by `auxel_mlplatform` (NOLOGIN). A bounded LOGIN reader is required.

## Decision

1. Create LOGIN role `auxel_inf_svc` (migration `051_inference_service_reader.sql`).
2. Grants: `USAGE` on schema `mlplatform`; `SELECT` on `mlplatform.feature_values_raw`, `mlplatform.dataset_versions` only.
3. No INSERT/UPDATE/DELETE. No grants on `public`. No raw `child_id` in metrics.
4. Privilege-guard may allow those grants only when this ADR is cited and the grantee is `auxel_inf_svc`.

## References

- [005-aac-inference-confidence.md](./005-aac-inference-confidence.md)
- [001-mlplatform-schema-objects.md](./001-mlplatform-schema-objects.md)
