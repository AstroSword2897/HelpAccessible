// Owner review of #278 (Gate 2 safe failure, 2026-11-21): the BLM abstains only when logged ABC history is cut off.
import { describe, expect, it } from "vitest";
import type { BehaviorEvent } from "../../schema";
import { evaluateMeasurementQuality } from "./measurementQuality";

const NOW = Date.parse("2026-11-20T12:00:00.000Z");
const WINDOW_START = NOW - 28 * 86_400_000;
const PROMPTS = { full: 0, partial: 0, gesture: 0, independent: 0, unknown: 0 };
const abc = (id: number, analysisPeriod?: "baseline" | "intervention") =>
  ({ id, childId: 1, occurredAt: new Date(NOW - id * 3_600_000), severity: "high", analysisPeriod }) as unknown as BehaviorEvent;
const meta = (eventsTruncated: boolean, abcEventsTruncated: boolean) => ({
  eventsTruncated,
  abcEventsTruncated,
  eventsLoadedAbc: 1,
  eventsInWindowAbc: 1,
  eventsLoadedTablet: 200,
  eventsInWindowTablet: 250,
});
const evaluate = (events: BehaviorEvent[], loadMeta?: ReturnType<typeof meta>) =>
  evaluateMeasurementQuality({ behaviorEvents: events, loadMeta, windowStartMs: WINDOW_START, windowEndMs: NOW, promptLevelObservations: PROMPTS }).quality;

describe("evaluateMeasurementQuality", () => {
  it("abstains when the ABC history is cut off", () => {
    const q = evaluate([abc(1)], meta(true, true));
    expect(q.status).toBe("abstained");
    expect(q.abstentionReasons).toEqual(["EVENTS_TRUNCATED"]);
  });

  it("does not abstain when only tablet events were cut off", () => {
    const q = evaluate([abc(1)], meta(true, false));
    expect(q.status).toBe("sufficient");
    expect(q.abstentionReasons).toEqual([]);
  });

  it("does not abstain when there are no ABC entries; it reports zero intervention observations", () => {
    const q = evaluate([], meta(false, false));
    expect(q.status).toBe("sufficient");
    expect(q.abstentionReasons).toEqual([]);
    expect(q.interventionObservationCount).toBe(0);
  });

  it("keeps baseline entries out of the intervention count", () => {
    const q = evaluate([abc(1, "baseline"), abc(2), abc(3, "intervention")], meta(false, false));
    expect(q.baselineObservationCount).toBe(1);
    expect(q.interventionObservationCount).toBe(2);
    expect(q.baselineComparison).toBe("available_not_used_for_eligibility");
  });
});
