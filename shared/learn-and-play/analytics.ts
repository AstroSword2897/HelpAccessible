export const LAP_ANALYTICS_EVENTS = [
  "trial_completed",
  "help_stepped_down",
  "rank_up",
  "stars_awarded",
  "routine_completed",
  "mismatch_override",
] as const;

export type LapAnalyticsEvent = (typeof LAP_ANALYTICS_EVENTS)[number];

export function isLapAnalyticsEvent(value: string): value is LapAnalyticsEvent {
  return (LAP_ANALYTICS_EVENTS as readonly string[]).includes(value);
}
