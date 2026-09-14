# Ops soak evidence templates (P3b / P4b / P5b)

Do **not** fill measured soak fields without E4/E5 evidence. Empty = not claimed.

## P3b — assessment-service staging soak

| Field | Value |
|-------|-------|
| ASSESSMENT_VIA_SERVICE enabled_at | |
| ASSESSMENT_VIA_SERVICE disabled_at (if ended) | |
| continuous_hours | |
| parity_start_defects | |
| parity_end_defects | |
| S3 AuthZ checklist complete | |
| status | `PENDING_CALENDAR_SOAK` |

Linear AUX-80/85 Done only when continuous_hours ≥ 48 and parity defects = 0 at start and end.

## P4b — AAC cutover (AUX-77)

| Field | Value |
|-------|-------|
| dual_write_enabled_at | |
| consistency_zero_defect_window_start | |
| consistency_zero_defect_window_end | |
| rollback_test_at | |
| AAC_MONOLITH_TABLET_EVENTS=0_at | |
| zero_monolith_ingest_hours | |
| eval_status | |
| status | `OPS_GATED` |

## P5b — AUTH_VERIFY prod rollout

| Field | Value |
|-------|-------|
| stage_1_percent | |
| stage_1_started_at | |
| stage_2_percent | |
| stage_2_started_at | |
| OpenAPI_signoff_artifact | |
| status | `OPS_GATED` / `PENDING_SECURITY_OR_ARCH_APPROVAL` |

## P1b — psychometrics ops (reference)

| Field | Value |
|-------|-------|
| migration_064_staging_applied_at | |
| parity_streak | |
| shadow_report_path | |
| GATE_VERDICT | must remain `NOT_VERIFIED` until human procedure |
| status | `OPS_GATED` |
