import type { BehaviorEvent } from "../../schema";

export type AbcSeverityCounts = Readonly<{
  low: number;
  medium: number;
  high: number;
}>;

/** Count low/medium/high ABC events already filtered to the analysis window. */
export function countAbcSeverityInWindow(
  abcInWindow: readonly BehaviorEvent[],
): AbcSeverityCounts {
  let low = 0;
  let medium = 0;
  let high = 0;
  for (const event of abcInWindow) {
    switch (event.severity) {
      case "low":
        low += 1;
        break;
      case "medium":
        medium += 1;
        break;
      case "high":
        high += 1;
        break;
      default:
        break;
    }
  }
  return Object.freeze({ low, medium, high });
}

/**
 * Reference implementation of the pre-v3.2 pipeline digest severity loop (test equivalence only).
 */
export function referenceDigestSeverityCounts(
  behaviorEvents: readonly BehaviorEvent[],
  windowStartMs: number,
  nowMs: number,
): AbcSeverityCounts {
  const counts = { low: 0, medium: 0, high: 0 };
  for (const e of behaviorEvents) {
    const ms = new Date(String(e.occurredAt)).getTime();
    if (Number.isNaN(ms) || ms < windowStartMs || ms > nowMs) continue;
    if (e.severity === "low" || e.severity === "medium" || e.severity === "high") {
      counts[e.severity] += 1;
    }
  }
  return Object.freeze(counts);
}
