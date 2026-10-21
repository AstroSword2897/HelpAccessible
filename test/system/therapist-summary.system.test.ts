/** @vitest-environment node */
/**
 * Found by the therapist synthetic (plan 1.3): on Postgres, a linked therapist's summary of any child with a care plan
 * answered 500, because review_date (a timestamp) reached the response schema as a Date where it expects a date
 * string. The in-memory storage never showed it. Also: an unlinked therapist is refused and gets nothing.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DatabaseStorage, resetStorageForTests, setStorageForTests, storage } from "../../server/storage";
import type { MemoryStorage } from "../../server/storage";
import { generateInviteToken } from "../../server/therapistAuth";
import { registerPhase4Routes } from "../../server/registerPhase4Routes";
import { withRealSessionApp } from "../../server/routes/childModeTestHarness";
import { GOAL_TEXT_VERSION } from "../../shared/behavior/carePlanPatch";

const hasDb = Boolean(process.env.DATABASE_URL?.trim());
const describeSystem = hasDb ? describe : describe.skip;

describeSystem("therapist summary of a child with a care plan (Postgres)", () => {
  beforeAll(() => {
    process.env.NODE_ENV = "test";
    setStorageForTests(new DatabaseStorage());
  });
  afterAll(() => resetStorageForTests());

  async function linkedFamily() {
    const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const caregiver = await storage.createUser({ email: `sum-cg-${stamp}@example.com`, passwordHash: "h", name: "Caregiver", role: "caregiver" });
    const child = await storage.createChildProfile({ userId: caregiver.id, name: `sum-child-${stamp}`, avatar: "a.png", theme: "calm", complexityLevel: 1, interfaceType: "hybrid" });
    const therapist = await storage.createUser({ email: `sum-th-${stamp}@example.com`, passwordHash: "h", name: "Therapist", role: "therapist" } as Parameters<MemoryStorage["createUser"]>[0]);
    const outsider = await storage.createUser({ email: `sum-out-${stamp}@example.com`, passwordHash: "h", name: "Other", role: "therapist" } as Parameters<MemoryStorage["createUser"]>[0]);
    const { token, tokenHash } = generateInviteToken();
    const invite = await storage.createTherapistInvite({ tokenHash, caregiverId: caregiver.id, childId: child.id, inviteeEmail: therapist.email, expiresAt: new Date(Date.now() + 86_400_000) });
    // SEC-2: Postgres stores the hash and a non-secret column value, never the token.
    expect(invite.token).toBe(`hash-only:${tokenHash}`);
    await storage.acceptTherapistInvite({ inviteId: invite.id, therapistId: therapist.id, childId: child.id, caregiverId: caregiver.id, linkExpiresAt: new Date(Date.now() + 86_400_000) });
    await storage.appendCarePlanItems(child.id, [
      {
        goalText: "Use a visual schedule before transitions",
        interventionId: "PRE_TRANSITION_VISUAL_SCHEDULE",
        sourcePatternId: "transition_escape",
        sourceRuleId: "test-rule",
        reviewDate: new Date("2026-11-04T12:00:00Z"),
        status: "active",
        source: "rule_engine",
        goalTextVersion: GOAL_TEXT_VERSION,
      },
    ]);
    return { child, therapist, outsider };
  }

  const register = (app: Parameters<typeof registerPhase4Routes>[0]) => registerPhase4Routes(app, storage);

  it("answers the linked therapist with the care plan and its review date as YYYY-MM-DD", async () => {
    const f = await linkedFamily();
    await withRealSessionApp(register, async ({ request, loginAs }) => {
      const res = await request("GET", `/api/therapist/children/${f.child.id}/summary`, undefined, await loginAs(f.therapist));
      expect(res.status).toBe(200);
      const body = res.json as { childProfile: { displayName: string }; carePlanItems: { goalText: string; reviewDate: string | null }[] };
      expect(body.childProfile.displayName).toBe(f.child.name);
      expect(body.carePlanItems).toEqual([expect.objectContaining({ goalText: "Use a visual schedule before transitions", reviewDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) })]);
    });
  });

  it("refuses an unlinked therapist and returns nothing about the child", async () => {
    const f = await linkedFamily();
    await withRealSessionApp(register, async ({ request, loginAs }) => {
      const res = await request("GET", `/api/therapist/children/${f.child.id}/summary`, undefined, await loginAs(f.outsider));
      expect(res.status).toBe(403);
      expect(JSON.stringify(res.json)).not.toContain(f.child.name);
      expect(JSON.stringify(res.json)).not.toContain("visual schedule");
    });
  });
});
