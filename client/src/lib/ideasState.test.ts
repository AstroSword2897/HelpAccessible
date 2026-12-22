// V1-13 (docs/backlog/V1-13-dashboard-ideas-states-and-sos.md): the ideas section always names its state, and a
// resting idea is named only when the caregiver marked it done themselves (the gate never decided on resting ideas).
import { describe, expect, it } from "vitest";
import type { SuppressionEntry } from "@shared/behavior/interventionRules";
import { ideasViewState, restingLines } from "./ideasState";

const cooldown = (interventionId: SuppressionEntry["interventionId"], until?: string): SuppressionEntry => ({
  interventionId,
  reason: "cooldown",
  detail: "Cooldown 24h; last completed 0.2h ago",
  ...(until ? { until } : {}),
});

describe("ideasViewState", () => {
  const base = { listedCount: 0, emptyMessage: "Nothing new.", resting: [] as string[] };

  it("is loading while there is no data and no error", () => {
    expect(ideasViewState({ ...base, query: { hasData: false, isError: false } })).toEqual({ kind: "loading" });
  });

  it("is failed when the request failed and there is no data", () => {
    expect(ideasViewState({ ...base, query: { hasData: false, isError: true } })).toEqual({ kind: "failed" });
  });

  it("keeps showing data it already has when a later refetch fails", () => {
    expect(ideasViewState({ ...base, listedCount: 2, query: { hasData: true, isError: true } })).toEqual({ kind: "available" });
  });

  it("is available when at least one idea is listed", () => {
    expect(ideasViewState({ ...base, listedCount: 1, query: { hasData: true, isError: false } })).toEqual({ kind: "available" });
  });

  it("is empty with the given sentence and resting lines when nothing is listed", () => {
    const resting = ["One idea is resting for now: it was tried recently, or it isn't a good fit at the moment."];
    expect(ideasViewState({ ...base, resting, query: { hasData: true, isError: false } })).toEqual({
      kind: "empty",
      message: "Nothing new.",
      resting,
    });
  });
});

describe("restingLines", () => {
  const doneAt = { ENABLE_REGULATION_MODE: "2026-12-22T23:33:38.324Z" };

  it("names a cooldown idea the caregiver marked done, with the date it can come back", () => {
    const [line, ...rest] = restingLines([cooldown("ENABLE_REGULATION_MODE", "2026-12-24T18:00:00.000Z")], doneAt);
    expect(rest).toEqual([]);
    expect(line).toMatch(/^Offer the calm break on the tablet: you marked this done\. It can be suggested again from Thu, Dec 24, \d{1,2}:\d{2} (AM|PM)\.$/);
  });

  it("names it without a date when the server gave no valid time", () => {
    expect(restingLines([cooldown("ENABLE_REGULATION_MODE", "not-a-date")], doneAt)).toEqual([
      "Offer the calm break on the tablet: you marked this done. It is resting for now.",
    ]);
    expect(restingLines([cooldown("ENABLE_REGULATION_MODE")], doneAt)).toEqual([
      "Offer the calm break on the tablet: you marked this done. It is resting for now.",
    ]);
  });

  it("only counts a cooldown idea with no recorded Done (the caregiver may never have seen it)", () => {
    expect(restingLines([cooldown("PREPARE_QUIET_SPACE", "2026-12-24T18:00:00.000Z")], doneAt)).toEqual([
      "One idea is resting for now: it was tried recently, or it isn't a good fit at the moment.",
    ]);
  });

  it("never names a contraindicated or on-hold idea, even one marked done", () => {
    const lines = restingLines(
      [
        { interventionId: "ENABLE_REGULATION_MODE", reason: "contraindication", detail: "x" },
        { interventionId: "REVIEW_SENSORY_ENVIRONMENT", reason: "blocked_by_pattern", detail: "y" },
      ],
      { ...doneAt, REVIEW_SENSORY_ENVIRONMENT: "2026-12-22T23:33:47.407Z" },
    );
    expect(lines).toEqual(["2 ideas are resting for now: they were tried recently, or aren't a good fit at the moment."]);
  });

  it("counts an idea once and does not name it when any of its entries is not a cooldown", () => {
    const lines = restingLines(
      [cooldown("ENABLE_REGULATION_MODE", "2026-12-24T18:00:00.000Z"), { interventionId: "ENABLE_REGULATION_MODE", reason: "contraindication", detail: "x" }],
      doneAt,
    );
    expect(lines).toEqual(["One idea is resting for now: it was tried recently, or it isn't a good fit at the moment."]);
  });

  it("names the ideas marked done, then counts the rest as 'more'", () => {
    const lines = restingLines(
      [
        cooldown("ENABLE_REGULATION_MODE", "2026-12-24T18:00:00.000Z"),
        cooldown("CELEBRATE_STEADY_COMMUNICATION", "2026-12-25T18:00:00.000Z"),
        cooldown("PREPARE_QUIET_SPACE", "2026-12-24T18:00:00.000Z"),
        { interventionId: "LOG_ABC_WITH_CONTEXT_TAGS", reason: "contraindication", detail: "x" },
      ],
      { ...doneAt, CELEBRATE_STEADY_COMMUNICATION: "2026-12-22T23:33:49.975Z" },
    );
    expect(lines).toHaveLength(3);
    expect(lines[0]).toMatch(/^Offer the calm break on the tablet: you marked this done/);
    expect(lines[1]).toMatch(/^Praise Talk use: you marked this done/);
    expect(lines[2]).toBe("2 more ideas are resting for now.");
  });

  it("says 'One more idea' when exactly one is counted beside a named one", () => {
    const lines = restingLines([cooldown("ENABLE_REGULATION_MODE"), cooldown("PREPARE_QUIET_SPACE")], doneAt);
    expect(lines[1]).toBe("One more idea is resting for now.");
  });

  it("gives no lines when nothing rests", () => {
    expect(restingLines([], doneAt)).toEqual([]);
  });

  it("never shows an intervention id or the server's detail text", () => {
    const text = restingLines(
      [cooldown("ENABLE_REGULATION_MODE", "2026-12-24T18:00:00.000Z"), cooldown("PREPARE_QUIET_SPACE")],
      doneAt,
    ).join(" ");
    expect(text).not.toMatch(/[A-Z]{2,}_[A-Z_]+/);
    expect(text).not.toMatch(/Cooldown|last completed/);
  });
});
