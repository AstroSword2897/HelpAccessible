# DASH-1: recommendations show on Analytics, before the activity logs

_Tier B (caregiver dashboard layout). Branch `feat/dashboard-analytics-recommendations` from
`origin/main` @ `a6e4ce5`. Owner request 2026-10-10: "In the Dashboard make sure the
recommendations show up under analytics before the activity logs"._

## 1. Problem

- The sidebar's **Analytics** item (`/dashboard/analytics`, `DashboardLayout.tsx`) opens
  `Logs.tsx`, whose heading is "Activity Logs". It shows no recommendations.
- The "What to do next" recommendations card (ranked behaviour recommendations, Add to care plan,
  Done) exists only inline in `Overview.tsx`.

## 2. Intended behaviour

- **Analytics page:** titled "Analytics", matching the sidebar. Its first section is the
  "What to do next" card; then an "Activity Logs" section with the filters, the recent tablet
  activity and the history, as before.
- **The card** is moved, unchanged, into `BehaviorRecommendationsCard`. Same disclosure text, same
  top-3 list, same Add to care plan and Done actions, cooldowns and toasts, and the same
  "patterns but nothing eligible" note.
- **Overview** renders the same component in the same place. It looks and works as before.
- **No data or API change:** the card uses the existing `GET /api/behavior/recommendations` and
  outcomes hooks, which React Query shares between pages.

## 3. Governance

- ADR-003: recommendations are derived-only. This is a display move.
- Banned-copy: no new caregiver-facing claims (`RECOMMENDATION_DISCLOSURE` stays).

## 4. Responsibilities

| Unit | Responsibility |
|---|---|
| `client/src/components/dashboard/BehaviorRecommendationsCard.tsx` (new) | The card, moved from Overview |
| `client/src/pages/dashboard/Logs.tsx` | Analytics title; card first; Activity Logs section heading |
| `client/src/pages/dashboard/Overview.tsx` | Renders the component instead of the inline card; drops the now-unused hooks and an already-unused `activeChild` |

## 5. Tests

- `Logs.test.tsx`: with a recommendation from `GET /api/behavior/recommendations` (schema-valid
  fixture):
  - the h1 is "Analytics";
  - "What to do next" and the recommendation title are shown;
  - the card's heading comes before the "Activity Logs" heading in the document.
  - Red against `main`'s `Logs.tsx`.
- **Existing Logs tests** are unchanged and pass.
- **Synthetics:** `assert_logs_row` still finds the "Activity Logs" heading.

## 6. Evidence (2026-10-10)

**Tests:**
- **Red before:** the new `Logs.test.tsx` case failed against `main`'s `Logs.tsx` (no "Analytics"
  heading, no card).
- **Mutation:** moving the card below the activity logs fails the order assertion.
- **Green after:** dashboard tests 6 files, 16 tests.

**Local CI mirror (`ci.yml`):** 22/23 steps passed at `0ebb785`.
- The unit step's tests all passed (321 files, 4474 tests), but 4 test files never started because
  of worker timeouts under heavy machine load.
- Those 4 (`pipeline`, `voiceTelemetryQueue`, `use-behavior-recommendations`, `adaptiveEngine`) were
  run on their own: 54/54 passed.
- An earlier run under the same load also timed out 3 unrelated tablet and settings tests at
  5000 ms. They passed in the rerun.

**Extra jobs:** 10/10, with Semgrep 0 findings.

**Synthetics** (integration tree with this branch, Learn & Play off):
`caregiver.behavior_recommendations`, `caregiver.dashboard` and `caregiver.tablet_talk` (which uses
`assert_logs_row`, the "Activity Logs" heading) passed.
