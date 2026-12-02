/** @vitest-environment node */
/** Plan 2.2: the daily job writes a closed week once and never rewrites it; apply stamps the rule-set version. */
import { describe, expect, it, vi } from "vitest";
import { MemoryStorage } from "../storage/MemoryStorage";
import { runRuleEffectivenessJob, scheduleRuleEffectivenessJob, STARTUP_JITTER_MAX_MS } from "./ruleEffectivenessJob";

const DAY = 864e5;

async function familyThatApplied(s: MemoryStorage, n: number) {
  const user = await s.createUser({ email: `re${n}@example.invalid`, passwordHash: "x", name: "P", role: "caregiver" } as Parameters<MemoryStorage["createUser"]>[0]);
  const child = await s.createChildProfile({ userId: user.id, name: "K", avatar: "a", theme: "calm", complexityLevel: 1, interfaceType: "hybrid" });
  for (let k = 1; k <= 3; k++) {
    await s.createBehaviorEvent({ childId: child.id, antecedent: "a", behavior: "b", consequence: "c", severity: "high", contextTags: [], notes: null, occurredAt: new Date(Date.now() - k * DAY) });
  }
  await s.applyCarePlanWithOutcomeSnapshot(
    child.id,
    [{ goalText: "g", interventionId: "PRE_TRANSITION_VISUAL_SCHEDULE", sourcePatternId: "A_B_HIGH_CORRELATION", sourceRuleId: "A_B_HIGH_CORRELATION→PRE_TRANSITION_VISUAL_SCHEDULE", reviewDate: new Date(Date.now() + 14 * DAY), status: "active", source: "rule_engine", goalTextVersion: 1 } as never],
    { windowDays: 28, patternIds: ["A_B_HIGH_CORRELATION"], severityCounts: { low: 0, medium: 0, high: 3 }, abcEventCount: 3, recommendationIds: ["PRE_TRANSITION_VISUAL_SCHEDULE"], rulesetVersion: "blm-ruleset-2",
      // ADR-019: the apply records what was displayed; the denominator counts displayed ideas.
      recommendationLineage: { displayed: ["PRE_TRANSITION_VISUAL_SCHEDULE"], selected: ["PRE_TRANSITION_VISUAL_SCHEDULE"], gateAllowed: ["PRE_TRANSITION_VISUAL_SCHEDULE"], gateRefused: [], applied: ["PRE_TRANSITION_VISUAL_SCHEDULE"], inPlan: ["PRE_TRANSITION_VISUAL_SCHEDULE"] } },
    { idempotencyKey: `re-${n}` },
  );
  return child.id;
}

describe("rule-effectiveness job (plan 2.2)", () => {
  it("stamps the rule-set version on applied items", async () => {
    const s = new MemoryStorage();
    const childId = await familyThatApplied(s, 1);
    expect((await s.listCarePlanItems(childId)).map((i) => i.rulesetVersion)).toEqual(["blm-ruleset-2"]);
  });

  it("writes nothing while the week is open", async () => {
    const s = new MemoryStorage();
    await familyThatApplied(s, 1);
    expect(await runRuleEffectivenessJob(s)).toMatchObject({ weeksInserted: 0 });
    expect(await s.listRuleEffectivenessWeeks()).toEqual([]);
  });

  it("writes a closed week once; a second run inserts nothing and the stored row is unchanged", async () => {
    const s = new MemoryStorage();
    for (let n = 0; n < 3; n++) await familyThatApplied(s, n);
    const later = new Date(Date.now() + 60 * DAY);
    expect(await runRuleEffectivenessJob(s, later)).toMatchObject({ locked: true, weeksInserted: 1 });
    const first = await s.listRuleEffectivenessWeeks();
    expect(first).toEqual([
      expect.objectContaining({ rulesetVersion: "blm-ruleset-2", applied: 3, recommended: 3, improving: 3, households: 3 }),
    ]);

    await familyThatApplied(s, 9); // late data for a new week: the stored week stays as it was
    expect(await runRuleEffectivenessJob(s, later)).toMatchObject({ weeksInserted: 0 });
    expect((await s.listRuleEffectivenessWeeks()).filter((w) => w.appliedWeek === first[0].appliedWeek)).toEqual(first);
  });
});

// D-20: a daily-only timer never fires when deployments are more often than daily.
describe("scheduleRuleEffectivenessJob (D-20)", () => {
  it("runs once after a random startup delay under 10 minutes, then daily", () => {
    const run = vi.fn();
    const after = vi.fn(() => ({}) as ReturnType<typeof setTimeout>);
    const every = vi.fn(() => ({}) as ReturnType<typeof setInterval>);
    const timers = scheduleRuleEffectivenessJob(run, {
      random: () => 0.5,
      after: after as unknown as typeof setTimeout,
      every: every as unknown as typeof setInterval,
    });
    expect(timers).toHaveLength(2);
    expect(after).toHaveBeenCalledWith(run, STARTUP_JITTER_MAX_MS / 2);
    expect(STARTUP_JITTER_MAX_MS).toBe(10 * 60 * 1000);
    expect(every).toHaveBeenCalledWith(run, 24 * 60 * 60 * 1000);
  });
});
