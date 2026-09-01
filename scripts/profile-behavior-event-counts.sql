-- Profile ABC and tablet event counts at 7d / 28d / 90d.
-- Run against a read replica or staging: psql $DATABASE_URL -f scripts/profile-behavior-event-counts.sql
-- Then set BEHAVIOR_PIPELINE_MAX_EVENTS = clamp(p99_90d * 1.5, 500, 15000).

SELECT
  window_days,
  percentile_cont(0.50) WITHIN GROUP (ORDER BY cnt) AS p50,
  percentile_cont(0.95) WITHIN GROUP (ORDER BY cnt) AS p95,
  percentile_cont(0.99) WITHIN GROUP (ORDER BY cnt) AS p99,
  MAX(cnt) AS max_cnt
FROM (
  SELECT 7 AS window_days, child_id, COUNT(*)::int AS cnt
  FROM behavior_events
  WHERE occurred_at >= NOW() - INTERVAL '7 days'
  GROUP BY child_id
  UNION ALL
  SELECT 28, child_id, COUNT(*)::int
  FROM behavior_events
  WHERE occurred_at >= NOW() - INTERVAL '28 days'
  GROUP BY child_id
  UNION ALL
  SELECT 90, child_id, COUNT(*)::int
  FROM behavior_events
  WHERE occurred_at >= NOW() - INTERVAL '90 days'
  GROUP BY child_id
) s
GROUP BY window_days
ORDER BY window_days;

SELECT
  window_days,
  percentile_cont(0.50) WITHIN GROUP (ORDER BY cnt) AS p50,
  percentile_cont(0.95) WITHIN GROUP (ORDER BY cnt) AS p95,
  percentile_cont(0.99) WITHIN GROUP (ORDER BY cnt) AS p99,
  MAX(cnt) AS max_cnt
FROM (
  SELECT 7 AS window_days, child_id, COUNT(*)::int AS cnt
  FROM tablet_events
  WHERE occurred_at >= NOW() - INTERVAL '7 days'
  GROUP BY child_id
  UNION ALL
  SELECT 28, child_id, COUNT(*)::int
  FROM tablet_events
  WHERE occurred_at >= NOW() - INTERVAL '28 days'
  GROUP BY child_id
  UNION ALL
  SELECT 90, child_id, COUNT(*)::int
  FROM tablet_events
  WHERE occurred_at >= NOW() - INTERVAL '90 days'
  GROUP BY child_id
) s
GROUP BY window_days
ORDER BY window_days;
