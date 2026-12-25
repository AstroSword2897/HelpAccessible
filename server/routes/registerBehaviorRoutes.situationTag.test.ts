/** @vitest-environment node */
/**
 * TRIG-1 end to end through the real recommendations route: three differently worded "transition" entries (scenario
 * B from the 2026-12-25 walkthrough) now suggest "Show what's coming before a change", from the repeated trigger.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { server as mswServer } from "../../test/setup";
import { storage, resetStorageForTests } from "../storage";
import { seedFamily, withBehaviorApp } from "./behaviorTestHarness";

beforeAll(() => mswServer.close());
afterAll(() => mswServer.listen({ onUnhandledRequest: "error" }));
beforeEach(() => resetStorageForTests());

const HOUR = 3_600_000;
type Recs = {
  patterns: Array<{ patternId: string; summary: string; evidence: { situationTag?: string; count?: number } }>;
  recommendations: Array<{ interventionId: string; trace: Array<{ patternId: string }> }>;
};

describe("scenario B: the same situation, worded differently (TRIG-1)", () => {
  it("suggests the schedule from the repeated 'transition' trigger", async () => {
    const { caregiver, childId } = await seedFamily("scenario-b");
    const logged = [
      ["Time to leave the park", "Dropped to the ground", "high", 50],
      ["Had to stop the video", "Screamed", "medium", 30],
      ["Asked to come to dinner", "Hid under the table", "high", 10],
    ] as const;
    for (const [antecedent, behavior, severity, hoursAgo] of logged) {
      await storage.createBehaviorEvent({
        childId,
        antecedent,
        behavior,
        consequence: "Waited",
        severity,
        contextTags: ["transition"],
        notes: null,
        occurredAt: new Date(Date.now() - hoursAgo * HOUR),
      });
    }
    await withBehaviorApp(caregiver, async (request) => {
      const recs = (await request("GET", `/api/behavior/recommendations?childId=${childId}`)).json as Recs;
      const loop = recs.patterns.find((p) => p.patternId === "A_B_HIGH_CORRELATION_ESCALATING");
      expect(loop?.evidence).toMatchObject({ situationTag: "transition", count: 3 });
      // The caregiver's "What we've seen" text: the tag and the newest entry, never one wording for all three.
      expect(loop?.summary).toMatch(/^Logged 3 times in 28 days, each tagged "transition", before a hard moment \(most recently "Asked to come to dinner" before "Hid under the table"\)/);
      const schedule = recs.recommendations.find((r) => r.interventionId === "PRE_TRANSITION_VISUAL_SCHEDULE");
      expect(schedule?.trace.map((t) => t.patternId)).toContain("A_B_HIGH_CORRELATION_ESCALATING");
    });
  });
});
