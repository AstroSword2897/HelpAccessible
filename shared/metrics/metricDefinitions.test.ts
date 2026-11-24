// Consolidation package 5 (docs/behavior/REPORTING_AND_REVIEW.md §1.1): one definition per metric, and one selector
// where two pages show the same number.
import { describe, expect, it } from "vitest";
import { METRIC_DEFINITIONS, metricSourceLine, sumDailyCountsInWindow, type MetricId } from "./metricDefinitions";

describe("metric definitions", () => {
  it("defines every field for every metric, and every metric is descriptive", () => {
    for (const [id, def] of Object.entries(METRIC_DEFINITIONS)) {
      expect(def.label, id).toBeTruthy();
      expect(["events", "episodes", "completions"], id).toContain(def.counts);
      expect(["child_tablet", "caregiver_logged", "system"], id).toContain(def.source);
      expect(def.kind, id).toBe("descriptive");
      expect(def.inclusion, id).toBeTruthy();
      expect(def.missingData, id).toMatch(/not (everything|recorded)/i);
    }
  });

  it("counts a calm break once (an episode: the enter, never enter and exit)", () => {
    expect(METRIC_DEFINITIONS.calm_breaks.counts).toBe("episodes");
    expect(METRIC_DEFINITIONS.calm_breaks.inclusion).toMatch(/regulation_enter_requested/);
    expect(METRIC_DEFINITIONS.calm_breaks.inclusion).not.toMatch(/regulation_exit/);
  });

  it("counts ideas done as completions, which are attempts, not results", () => {
    expect(METRIC_DEFINITIONS.ideas_done.counts).toBe("completions");
    expect(metricSourceLine("ideas_done", "last 28 days")).toMatch(/attempt, not a result/);
  });

  it("says source and window in one line", () => {
    expect(metricSourceLine("talk_uses", "last 28 days")).toBe("From the child's tablet · last 28 days · each tap counted");
    expect(metricSourceLine("hard_moments_logged" as MetricId, "by week, last 4 weeks")).toMatch(/^From moments you logged · by week, last 4 weeks/);
  });
});

describe("sumDailyCountsInWindow", () => {
  const today = new Date(Date.UTC(2026, 10, 23, 15, 0)); // UTC Nov 23
  const days = [
    { day: "2026-11-23", count: 2 },
    { day: "2026-11-20", count: 3 },
    { day: "2026-10-27", count: 4 }, // day 28 counting today: inside a 28-day window
    { day: "2026-10-26", count: 100 }, // day 29: outside
  ];

  it("sums the days inside the window, counting today as day 1", () => {
    expect(sumDailyCountsInWindow(days, 28, today)).toBe(9);
    expect(sumDailyCountsInWindow(days, 7, today)).toBe(5);
  });

  it("ignores days in the future and malformed days", () => {
    expect(sumDailyCountsInWindow([...days, { day: "2026-11-24", count: 50 }, { day: "nope", count: 50 }], 7, today)).toBe(5);
  });

  // Review of package 5: the server buckets by UTC day. At 8pm on Nov 22 in Los Angeles it is already Nov 23 in UTC,
  // and the evening's taps are in the "2026-11-23" bucket: they must count.
  it("counts the UTC bucket that is 'tomorrow' for a caregiver west of UTC", () => {
    const previous = process.env.TZ;
    process.env.TZ = "America/Los_Angeles";
    try {
      const evening = new Date("2026-11-23T04:00:00.000Z"); // Nov 22, 8pm in Los Angeles
      expect(sumDailyCountsInWindow([{ day: "2026-11-23", count: 5 }, { day: "2026-11-22", count: 2 }], 7, evening)).toBe(7);
    } finally {
      if (previous === undefined) delete process.env.TZ;
      else process.env.TZ = previous;
    }
  });
});
