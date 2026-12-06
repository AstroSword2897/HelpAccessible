/** Plan 2.2 (docs/behavior/RULE_EFFECTIVENESS.md): read-only rule effectiveness, exact counts at each boundary. */
import { describe, expect, it } from "vitest";
import {
  closedWeeklyRows,
  isoWeekStart,
  isWeekClosed,
  latestClosedWeek,
  releaseWeek,
  releaseWindow,
  trailingWindow,
  windowRemainder,
  windowTriggers,
  type ChildInput,
} from "./ruleEffectiveness";

const DAY = 864e5;
const NOW = new Date("2026-10-17T12:00:00Z");
const RULE = "A_B_HIGH_CORRELATION→PRE_TRANSITION_VISUAL_SCHEDULE";
const IV = "PRE_TRANSITION_VISUAL_SCHEDULE";
const APPLIED = new Date("2026-08-04T10:00:00Z"); // week 2026-08-03, closes 2026-09-07

/** A child whose high-severity count changes by `delta` across the 28 days after applying. */
function child(id: number, opts: { tried?: boolean; delta?: number; household?: number } = {}): ChildInput {
  const before = 3;
  const after = Math.max(0, before + (opts.delta ?? 0));
  const high = [
    ...Array.from({ length: before }, (_, k) => new Date(APPLIED.getTime() - (k + 1) * DAY)),
    ...Array.from({ length: after }, (_, k) => new Date(APPLIED.getTime() + (k + 1) * DAY)),
  ];
  const householdId = opts.household ?? 100 + id;
  return {
    childId: id,
    householdId,
    items: [{ childId: id, householdId, ruleId: RULE, interventionId: IV, patternId: "A_B_HIGH_CORRELATION", rulesetVersion: "blm-ruleset-2", appliedAt: APPLIED, reviewDate: new Date(APPLIED.getTime() + 14 * DAY) }],
    completions: opts.tried ? [{ interventionId: IV, completedAt: new Date(APPLIED.getTime() + 3 * DAY) }] : [],
    snapshots: [{ snapshotAt: APPLIED, patternIds: ["A_B_HIGH_CORRELATION"], displayedRecommendationIds: [IV], rulesetVersion: "blm-ruleset-2" }],
    highSeverityAt: high,
  };
}

describe("cohort weeks", () => {
  it("weeks start on Monday (UTC) and close exactly 35 days later", () => {
    expect(isoWeekStart(APPLIED)).toBe("2026-08-03");
    expect(isWeekClosed("2026-08-03", new Date("2026-09-06T23:59:59Z"))).toBe(false);
    expect(isWeekClosed("2026-08-03", new Date("2026-09-07T00:00:00Z"))).toBe(true);
    expect(latestClosedWeek(NOW)).toBe("2026-09-07");
  });

  it("an open week is never reported", () => {
    const recent = { ...child(1), items: [{ ...child(1).items[0], appliedAt: new Date("2026-10-01T10:00:00Z") }] };
    expect(closedWeeklyRows([recent], [RULE], NOW).filter((r) => r.appliedWeek === "2026-09-28")).toEqual([]);
  });
});

// ADR-019 / Package 2: "children who saw the rule" counts what the caregiver's page displayed, not every generated idea.
describe("recommended denominator", () => {
  it("counts a child only when the idea was displayed at the apply", () => {
    const shown = child(1);
    const notShown = { ...child(2), snapshots: [{ ...child(2).snapshots[0], displayedRecommendationIds: [] }] };
    const [row] = closedWeeklyRows([shown, notShown], [RULE], NOW);
    expect(row.recommended).toBe(1);
  });
});

describe("closed-week counts", () => {
  const deltas = [-2, -2, -2, -2, 2, 2, 2, 1, 1, 1, 1, 1];
  const kids = deltas.map((d, i) => child(i, { tried: i % 2 === 0, delta: d }));
  const [row] = closedWeeklyRows(kids, [RULE], NOW);

  it("counts each measure exactly, with ±2 at the adverse/improving edge and +1 neutral", () => {
    expect(row).toMatchObject({
      rulesetVersion: "blm-ruleset-2",
      ruleId: RULE,
      appliedWeek: "2026-08-03",
      recommended: 12,
      applied: 12,
      practising: 6,
      pastReview: 12,
      stalled: 6,
      mature: 12,
      improving: 4,
      adverse: 3,
      neutral: 5,
      households: 12,
    });
  });

  it("counts a child once per week as recommended, and households once each", () => {
    const sameHome = [child(1, { household: 7 }), child(2, { household: 7 })];
    const twice = { ...sameHome[0], snapshots: [...sameHome[0].snapshots, { ...sameHome[0].snapshots[0], snapshotAt: new Date(APPLIED.getTime() + DAY) }] };
    const [r] = closedWeeklyRows([twice, sameHome[1]], [RULE], NOW);
    expect(r).toMatchObject({ recommended: 2, applied: 2, households: 1 });
  });

  it("carries no child or household id", () => {
    expect(Object.keys(row).some((k) => /child|household(?!s)/i.test(k))).toBe(false);
  });
});

describe("small cells", () => {
  const [row] = closedWeeklyRows(Array.from({ length: 12 }, (_, i) => child(i)), [RULE], NOW);

  it("releases counts at 10 applied items from 5 households", () => {
    expect(releaseWeek({ ...row, applied: 10, households: 5 }).suppressed).toBe(false);
  });

  it.each([{ applied: 9 }, { households: 4 }])("withholds counts and rates below the minimum: %o", (over) => {
    expect(releaseWeek({ ...row, ...over })).toMatchObject({ suppressed: true, counts: null, rates: null });
  });
});

describe("trailing windows and clinician review triggers", () => {
  const end = latestClosedWeek(NOW);

  it("a window under 20 mature items or 5 households is ineligible and never flags", () => {
    const w = trailingWindow(Array.from({ length: 19 }, (_, i) => child(i, { delta: 2 })), "blm-ruleset-2", RULE, end, NOW);
    expect(w).toMatchObject({ eligible: false, rates: null });
    expect(windowTriggers(w)).toEqual([]);
  });

  it("stall_rate fires at 50 % and not below", () => {
    const at = Array.from({ length: 20 }, (_, i) => child(i, { tried: i >= 10 }));
    const below = Array.from({ length: 20 }, (_, i) => child(i, { tried: i >= 9 }));
    expect(windowTriggers(trailingWindow(at, "blm-ruleset-2", RULE, end, NOW))).toContain("stall_rate");
    expect(windowTriggers(trailingWindow(below, "blm-ruleset-2", RULE, end, NOW))).not.toContain("stall_rate");
  });

  it("adverse_rate fires at 20 % only when adverse outweighs improving", () => {
    const adverse = Array.from({ length: 20 }, (_, i) => child(i, { tried: true, delta: i < 4 ? 2 : 0 }));
    const balanced = Array.from({ length: 20 }, (_, i) => child(i, { tried: true, delta: i < 4 ? 2 : i < 8 ? -2 : 0 }));
    expect(windowTriggers(trailingWindow(adverse, "blm-ruleset-2", RULE, end, NOW))).toEqual(["adverse_rate"]);
    expect(windowTriggers(trailingWindow(balanced, "blm-ruleset-2", RULE, end, NOW))).toEqual([]);
  });

  it("households in a window are distinct across weeks, not summed", () => {
    const kids = Array.from({ length: 20 }, (_, i) => child(i, { household: i % 4 }));
    expect(trailingWindow(kids, "blm-ruleset-2", RULE, end, NOW)).toMatchObject({ households: 4, eligible: false });
  });
});

// D-20: tests that kill the surviving mutations M5 and M9, and the differencing probe inverted.
describe("review date and apply_rate (D-20: M9, M5)", () => {
  it("a try after the review date is neither practising nor a reason to clear stalled (M9)", () => {
    const late = { ...child(1), completions: [{ interventionId: IV, completedAt: new Date(APPLIED.getTime() + 20 * DAY) }] };
    const [row] = closedWeeklyRows([late], [RULE], NOW);
    expect(row).toMatchObject({ practising: 0, pastReview: 1, stalled: 1 });
  });

  it("apply_rate fires at 10 % with at least 50 recommended, and not above 10 % (M5)", () => {
    const end = latestClosedWeek(NOW);
    const applied = Array.from({ length: 20 }, (_, i) => child(i, { tried: true }));
    const shownOnly = (n: number) =>
      Array.from({ length: n }, (_, i) => ({ ...child(1000 + i), items: [], highSeverityAt: [] }));
    const at = trailingWindow([...applied, ...shownOnly(180)], "blm-ruleset-2", RULE, end, NOW);
    const above = trailingWindow([...applied, ...shownOnly(179)], "blm-ruleset-2", RULE, end, NOW);
    expect(at).toMatchObject({ recommended: 200, applied: 20, eligible: true });
    expect(windowTriggers(at)).toContain("apply_rate");
    expect(windowTriggers(above)).not.toContain("apply_rate");
  });
});

describe("a released window never reveals a withheld week (D-20)", () => {
  const end = latestClosedWeek(NOW);
  const WEEK_B = new Date("2026-08-11T10:00:00Z"); // week 2026-08-10, inside the window ending 2026-09-07
  const inWeekB = (id: number, household: number) => {
    const c = child(id, { household });
    return { ...c, items: [{ ...c.items[0], appliedAt: WEEK_B, reviewDate: new Date(WEEK_B.getTime() + 14 * DAY) }] };
  };
  const weekA = Array.from({ length: 20 }, (_, i) => child(i)); // 20 items, 20 households: released
  const window = (kids: ChildInput[]) => trailingWindow(kids, "blm-ruleset-2", RULE, end, NOW);
  const remainder = (kids: ChildInput[], released: string[]) =>
    windowRemainder(kids, "blm-ruleset-2", RULE, end, new Set(released), NOW);

  it("withholds the window when the released weeks leave a small withheld week behind", () => {
    const kids = [...weekA, inWeekB(500, 500), inWeekB(501, 501), inWeekB(502, 502)];
    const released = closedWeeklyRows(kids, [RULE], NOW).filter((r) => !releaseWeek(r).suppressed).map((r) => r.appliedWeek);
    expect(released).toEqual(["2026-08-03"]);
    expect(remainder(kids, released)).toEqual({ applied: 3, households: 3 });
    expect(releaseWindow(window(kids), remainder(kids, released))).toMatchObject({ eligible: true, withheld: "differencing", counts: null, rates: null });
  });

  it("withholds it when the remainder has enough items but fewer than 5 households", () => {
    const kids = [...weekA, ...Array.from({ length: 10 }, (_, i) => inWeekB(600 + i, 600 + (i % 4)))];
    const r = remainder(kids, ["2026-08-03"]);
    expect(r).toEqual({ applied: 10, households: 4 });
    expect(releaseWindow(window(kids), r).withheld).toBe("differencing");
  });

  it("releases it when every week in it is released", () => {
    const kids = [...weekA, ...Array.from({ length: 10 }, (_, i) => inWeekB(700 + i, 700 + i))];
    const released = closedWeeklyRows(kids, [RULE], NOW).filter((r) => !releaseWeek(r).suppressed).map((r) => r.appliedWeek);
    expect(released.sort()).toEqual(["2026-08-03", "2026-08-10"]);
    const out = releaseWindow(window(kids), remainder(kids, released));
    expect(out).toMatchObject({ withheld: null, counts: { applied: 30, households: 30 } });
    expect(out.rates).not.toBeNull();
  });

  it("an ineligible window releases nothing but that it is too small", () => {
    const kids = Array.from({ length: 19 }, (_, i) => child(i));
    expect(releaseWindow(window(kids), remainder(kids, []))).toMatchObject({ eligible: false, withheld: "ineligible", counts: null, rates: null });
  });
});
