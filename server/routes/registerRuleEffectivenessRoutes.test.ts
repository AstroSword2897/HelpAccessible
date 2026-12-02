/** @vitest-environment node */
/** Plan 2.2: the rule-effectiveness route answers only the operator token; everyone else sees no route. */
import express from "express";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { server as mswServer } from "../../test/setup";
import { MemoryStorage } from "../storage/MemoryStorage";
import { registerRuleEffectivenessRoutes } from "./registerRuleEffectivenessRoutes";
import type { IStorage } from "../storage/types";
import { closedWeeklyRows, isoWeekStart, latestClosedWeek, type ChildInput, type WeeklyRow } from "@shared/behavior/ruleEffectiveness";
import { listenOnLoopback } from "../../test/listenOnLoopback";

beforeAll(() => mswServer.close());
afterAll(() => mswServer.listen({ onUnhandledRequest: "error" }));
afterEach(() => vi.unstubAllEnvs());

async function get(token?: string, storage: IStorage = new MemoryStorage()) {
  const app = express();
  registerRuleEffectivenessRoutes(app, storage);
  const srv = await listenOnLoopback(app);
  try {
    const { port } = srv.address() as AddressInfo;
    const res = await fetch(`http://127.0.0.1:${port}/api/behavior/rule-effectiveness`, {
      headers: token ? { "x-auxel-operator-token": token } : {},
    });
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  } finally {
    srv.close();
  }
}

describe("GET /api/behavior/rule-effectiveness (plan 2.2)", () => {
  it("is absent (404) when no operator token is configured, whatever is sent", async () => {
    vi.stubEnv("OPERATOR_API_TOKEN", "");
    expect((await get("anything")).status).toBe(404);
  });

  it.each([undefined, "wrong-token-123", "operator-secret-12"])("is absent (404) for a missing or wrong token: %s", async (token) => {
    vi.stubEnv("OPERATOR_API_TOKEN", "operator-secret-123");
    const res = await get(token);
    expect(res.status).toBe(404);
    expect(res.body).not.toHaveProperty("weeks");
  });

  it("answers the operator with closed weeks, windows and flags, stating its denominators and wording", async () => {
    vi.stubEnv("OPERATOR_API_TOKEN", "operator-secret-123");
    const res = await get("operator-secret-123");
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ weeks: [], windows: [], flags: [] });
    expect(res.body.denominators).toHaveProperty("stallRate");
    expect(String(res.body.wording)).toMatch(/associated with/);
  });
});

// D-20: the route releases weeks and windows only through the small-cell rules (kills M2 and M3), and never a
// window from which a withheld week could be recovered.
describe("what the operator route releases (D-20)", () => {
  const DAY = 864e5;
  const RULE = "A_B_HIGH_CORRELATION→PRE_TRANSITION_VISUAL_SCHEDULE";
  const IV = "PRE_TRANSITION_VISUAL_SCHEDULE";
  // Weeks inside the current window, from the real clock (the route uses it).
  const end = latestClosedWeek(new Date());
  const weekA = new Date(Date.parse(`${end}T10:00:00Z`) - 7 * DAY);
  const weekB = new Date(Date.parse(`${end}T10:00:00Z`));
  const kid = (id: number, appliedAt: Date, household = 100 + id): ChildInput => ({
    childId: id,
    householdId: household,
    items: [{ childId: id, householdId: household, ruleId: RULE, interventionId: IV, patternId: "A_B_HIGH_CORRELATION", rulesetVersion: "blm-ruleset-2", appliedAt, reviewDate: new Date(appliedAt.getTime() + 14 * DAY) }],
    completions: [],
    snapshots: [{ snapshotAt: appliedAt, patternIds: ["A_B_HIGH_CORRELATION"], displayedRecommendationIds: [IV], rulesetVersion: "blm-ruleset-2" }],
    highSeverityAt: [],
  });
  const stub = (children: ChildInput[], weeks: WeeklyRow[]) =>
    ({
      listRuleEffectivenessWeeks: async () => weeks,
      listRuleEffectivenessFlags: async () => [],
      listRuleEffectivenessInputs: async () => children,
    }) as unknown as IStorage;
  const asOperator = async (children: ChildInput[], weeks: WeeklyRow[]) => {
    vi.stubEnv("OPERATOR_API_TOKEN", "operator-secret-123");
    const res = await get("operator-secret-123", stub(children, weeks));
    expect(res.status).toBe(200);
    return res.body as { weeks: Array<Record<string, unknown>>; windows: Array<Record<string, unknown>> };
  };

  it("a stored week under the minimum is released without counts or rates (M2)", async () => {
    const children = Array.from({ length: 3 }, (_, i) => kid(i, weekA));
    const body = await asOperator(children, closedWeeklyRows(children, [RULE], new Date()));
    expect(body.weeks).toHaveLength(1);
    expect(body.weeks[0]).toMatchObject({ suppressed: true, counts: null, rates: null });
    expect(body.weeks[0]).not.toHaveProperty("applied");
  });

  it("an ineligible window releases no counts (M3)", async () => {
    const children = Array.from({ length: 12 }, (_, i) => kid(i, weekA));
    const body = await asOperator(children, closedWeeklyRows(children, [RULE], new Date()));
    expect(body.windows[0]).toMatchObject({ eligible: false, withheld: "ineligible", counts: null, rates: null });
  });

  it("a window is withheld when its released weeks would reveal a withheld one", async () => {
    const children = [...Array.from({ length: 20 }, (_, i) => kid(i, weekA)), kid(500, weekB), kid(501, weekB)];
    const weeks = closedWeeklyRows(children, [RULE], new Date());
    expect(weeks.map((w) => [w.appliedWeek, w.applied])).toEqual([
      [isoWeekStart(weekA), 20],
      [isoWeekStart(weekB), 2],
    ]);
    const body = await asOperator(children, weeks);
    expect(body.windows[0]).toMatchObject({ eligible: true, withheld: "differencing", counts: null, rates: null });
  });

  it("a window whose weeks are all released is released with its counts", async () => {
    const children = Array.from({ length: 20 }, (_, i) => kid(i, weekA));
    const body = await asOperator(children, closedWeeklyRows(children, [RULE], new Date()));
    expect(body.windows[0]).toMatchObject({ eligible: true, withheld: null, counts: { applied: 20, households: 20 } });
  });
});
