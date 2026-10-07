# Runbook: Playtime illustrated-world rollback

Owner: engineering lead (`@AstroSword2897`). Rollback is a **flag flip, not a deploy**.

## Rollback in one step

```bash
# In the environment serving households:
LAP_ILLUSTRATED_WORLD_PERCENT=0
```

Then restart/roll the API pods (or reload env) and verify within 5 minutes:

```bash
PLAYTIME_BASE_URL=... PLAYTIME_COOKIE=... PLAYTIME_CHILD_ID=... \
  npm run playtime:smoke      # illustratedWorld must report false
```

Rollback is safe by construction: theme resolution keeps working, `StorybookFrame` falls back to `ThemeEngine`, and preferences are **never** migrated backward.

## Signals

OTEL instruments (`server/observability/metrics.ts`) and the names Prometheus stores them under. The collector adds the `auxel_` namespace, and the ms histograms get a `_milliseconds` unit suffix. Bare `lap_*` names match nothing.

| Instrument | Prometheus | Meaning |
|------------|------------|---------|
| `lap.activity_interactive_ms` | `auxel_lap_activity_interactive_ms_milliseconds_bucket` | ActivityPlay mount → first interactive control. Labels `traffic_type`, `load_cache` (`cached` / `cold` / `none` / `unavailable`: where the activity's resources came from in that window). Buckets have edges at 2500 and 4000 ms |
| `lap.activity_transition_ms` | `auxel_lap_activity_transition_ms_milliseconds_bucket` | Trial finished → result rendered (`transition="trial_result"`, `status` ok/error), save round-trip included |
| `lap.fps_sample_total` | `auxel_lap_fps_sample_total` | Steady 2 s rAF samples received |
| `lap.fps_below_30_total` | `auxel_lap_fps_below_30_total` | Samples under 30 fps |
| `lap.theme_resolution_total` | `auxel_lap_theme_resolution_total` | Resolutions by `source` |
| `lap.theme_resolution_fallback_total` | `auxel_lap_theme_resolution_fallback_total` | Fallbacks by `reason` |

Dashboard: `_not recorded_` — paste the real Grafana/Datadog URL here on Day 1. **A missing dashboard URL means RUM is not proven and percent stays 0.**

The line above is a gate: `scripts/playtime-rollout.sh` and `scripts/playtime-week1-dod.sh` read it. Replace only the `_not recorded_` value, with the URL from the environment that serves households. The provisioned dashboard to point at is "AuXel Playtime RUM" (uid `auxel-playtime`, `deploy/observability/grafana/provisioning/dashboards/json/auxel-playtime.json`; local stack: `http://127.0.0.1:3001/d/auxel-playtime`). A local URL is not evidence of household RUM.

## Rollback triggers (1 hour window, tablet UAs)

Any one of these → percent 0 immediately, then investigate:

Household rollback ratios use **`traffic_type="household"` only**. Synthetic traffic and missing/invalid `trafficType` are excluded from these queries.

These are the expressions of the `auxel.playtime` alerts in `deploy/observability/prometheus-rules.yml`. They are tested in `deploy/observability/tests/playtime-rules.test.yml`.

1. Time-to-interactive p95 > 4000 ms (household). Alert `PlaytimeInteractiveLatencyHigh`.

```promql
histogram_quantile(0.95, sum(rate(auxel_lap_activity_interactive_ms_milliseconds_bucket{traffic_type="household"}[1h])) by (le)) > 4000
```

2. fps-below-30 ratio > 0.15 (household). Alert `PlaytimeLowFpsRatio`. The unit is a sampled ActivityPlay mount. Whether the 15% should instead be per Playtime session is decision DR-13 (owner TO CONFIRM).

```promql
sum(rate(auxel_lap_fps_below_30_total{traffic_type="household"}[1h])) / clamp_min(sum(rate(auxel_lap_fps_sample_total{traffic_type="household"}[1h])), 1e-9) > 0.15
```

3. AAC / Neutral Stop not hit-testable (manual report or incident).
4. Any caregiver or clinician sensory incident tagged `playtime-visual`.

**If RUM is down, treat it as a trigger** (alert `PlaytimeRumSilent`: household samples in the last 6 h, none in the last hour). No numbers means no rollout: set percent to 0 and do not fly blind.

Before this was fixed, the rules queried bare `lap_*` names and the ratio clamped its denominator to 1/s. None of these alerts could fire. If an environment ran with the old rules, its silence was not evidence of health.

## Triage order

1. Confirm the trigger is Playtime and not a global regression (check HTTP p95 / error-rate alerts first).
2. Flip percent to 0. Announce in the war-room channel with the trigger and the query output.
3. Check `auxel_lap_theme_resolution_fallback_total` by `reason`. A spike means the resolution API is failing, not the art.
4. On the dashboard, compare time-to-interactive by `load_cache`. Cold loads alone over target point at asset size or the network. Cached loads over target point at rendering on the device.
5. Re-run local gates before any fix merges:

```bash
npm run playtime:preflight
```

6. Record the rollback in [`PLAYTIME_STATUS.md`](../PLAYTIME_STATUS.md) with the trigger, timestamp, and residual percent.

## Flag reference

Read by `server/lapThemeFlags.ts`. In production every flag is opt-in (unset means off).

| Flag | Week-1 value | Effect |
|------|--------------|--------|
| `ENABLE_LEARN_AND_PLAY` | `1` where beta lives | Parent switch for all of Playtime |
| `LAP_THEME_RESOLVER` | `1` | `GET /theme-resolution` |
| `LAP_CAREGIVER_OVERRIDE` | `1` | `PUT /theme-preference` |
| `LAP_ILLUSTRATED_WORLD` | `1` only after Day 2 | Enables the layered art path |
| `LAP_ILLUSTRATED_WORLD_PERCENT` | `0` → `5` → `25` max | Cohort is `childId % 100 < percent` (server assignment only; childId never in RUM) |
| `LAP_GAME_FEEL` | `1` | Motion variants + capped particles |
| `LAP_KID_ONBOARDING` | **unset** | Blocked until legal dates the gate; CI enforces |
| `VITE_LAP_RUM_SAMPLE_RATE` | default `0.25` | Fraction of activity mounts that report RUM |

Raising the percent is gated on evidence, not opinion:

```bash
npm run playtime:rollout -- check 5
```

## Hotfix freeze (Day 6 onward)

Only two things may merge: a rollback, or a P0 fix for something a real household hit. Every hotfix must:

1. Pass `npm run playtime:preflight` locally before review.
2. Touch zero files under `shared/behavior/engine/`, `server/journeyEngine.ts`, `server/adaptiveEngine.ts`, `server/crisisEngine.ts`, `shared/behavior/interventionRules.ts`.
3. Carry no schema change (migration `064` stays unwritten while the legal gate is unsigned).
4. Be recorded in [`PLAYTIME_STATUS.md`](../PLAYTIME_STATUS.md).

## Paging

Visual-layer problems are not a clinical emergency: roll back and triage next business hour. Page the eng lead immediately only for a sensory incident, an AAC or Neutral Stop regression, or theme resolution returning 5xx for real children.

## Non-goals

- Do not migrate or clear caregiver preferences during a visual rollback.
- Do not disable Learn & Play wholesale (`ENABLE_LEARN_AND_PLAY`) for a visual-layer problem.
- Do not touch the behavior pipeline. Playtime only emits `game_started` / `game_completed`.
- Do not edit a gate script or sign-off doc to make a rollout check pass.
