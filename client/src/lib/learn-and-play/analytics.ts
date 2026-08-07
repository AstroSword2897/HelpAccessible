import type { LapAnalyticsEvent } from "@shared/learn-and-play";

/** Lightweight analytics shim — replace with real collector later. */
export function trackLapEvent(event: LapAnalyticsEvent, payload?: Record<string, unknown>) {
  if (typeof window !== "undefined" && import.meta.env.DEV) {
    console.debug("[lap-analytics]", event, payload ?? {});
  }
}
