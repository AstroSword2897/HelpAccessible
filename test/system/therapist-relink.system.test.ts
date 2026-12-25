/** @vitest-environment node */
/**
 * F-24 D2: a therapist re-invited after a revoke gets one link, and revoking the new invite really revokes it.
 * Before the fix, accepting the second invite inserted a second row and the lookup could return the old revoked one:
 * the therapist was refused, or (worse) revoking the new invite missed the active row. Two accepts in this file
 * (authRateLimit allows 10 per 15 minutes per IP). See docs/backlog/F-24-restore-migration-constraints.md §8.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DatabaseStorage, resetStorageForTests, setStorageForTests, storage } from "../../server/storage";
import type { MemoryStorage } from "../../server/storage";
import { generateInviteToken } from "../../server/therapistAuth";
import { registerPhase4Routes } from "../../server/registerPhase4Routes";
import { withRealSessionApp } from "../../server/routes/childModeTestHarness";

const hasDb = Boolean(process.env.DATABASE_URL?.trim());
const describeSystem = hasDb ? describe : describe.skip;

describeSystem("therapist re-link after a revoke (Postgres, through the routes)", () => {
  beforeAll(() => {
    process.env.NODE_ENV = "test";
    setStorageForTests(new DatabaseStorage());
  });
  afterAll(() => resetStorageForTests());

  const register = (app: Parameters<typeof registerPhase4Routes>[0]) => registerPhase4Routes(app, storage);

  async function invite(caregiverId: number, childId: number, email: string) {
    const { token, tokenHash } = generateInviteToken();
    const row = await storage.createTherapistInvite({
      tokenHash,
      caregiverId,
      childId,
      inviteeEmail: email,
      expiresAt: new Date(Date.now() + 86_400_000),
    });
    return { token, id: row.id };
  }

  it("re-activates the one link on a second accept, and revoking the new invite ends access", async () => {
    const stamp = `relink-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const caregiver = await storage.createUser({ email: `rl-cg-${stamp}@example.com`, passwordHash: "hash", name: "Caregiver", role: "caregiver" });
    const child = await storage.createChildProfile({
      userId: caregiver.id, name: `rl-child-${stamp}`, avatar: "child.png", theme: "calm", complexityLevel: 1, interfaceType: "hybrid",
    });
    const therapist = await storage.createUser({
      email: `rl-th-${stamp}@example.com`, passwordHash: "hash", name: "Therapist", role: "therapist",
    } as Parameters<MemoryStorage["createUser"]>[0]);
    const summary = `/api/therapist/children/${child.id}/summary`;
    const linksForPair = async () =>
      (await storage.listTherapistChildLinksForTherapist(therapist.id)).filter((l) => l.childId === child.id);

    await withRealSessionApp(register, async ({ request, loginAs }) => {
      const cg = await loginAs(caregiver);
      const th = await loginAs(therapist);

      const first = await invite(caregiver.id, child.id, therapist.email);
      expect((await request("POST", "/api/therapist/invites/accept", { token: first.token }, th)).status).toBe(200);
      expect((await request("GET", summary, undefined, th)).status).toBe(200);

      expect((await request("DELETE", `/api/therapist/invites/${first.id}`, undefined, cg)).status).toBe(200);
      expect((await request("GET", summary, undefined, th)).status).toBe(403);

      const second = await invite(caregiver.id, child.id, therapist.email);
      expect((await request("POST", "/api/therapist/invites/accept", { token: second.token }, th)).status).toBe(200);
      const relinked = await linksForPair();
      expect(relinked.map((l) => ({ status: l.status, inviteId: l.inviteId, revokedAt: l.revokedAt }))).toEqual([
        { status: "active", inviteId: second.id, revokedAt: null },
      ]);
      expect((await request("GET", summary, undefined, th)).status).toBe(200);

      expect((await request("DELETE", `/api/therapist/invites/${second.id}`, undefined, cg)).status).toBe(200);
      expect((await request("GET", summary, undefined, th)).status).toBe(403);
      expect((await linksForPair()).map((l) => l.status)).toEqual(["revoked"]);
    });
  });
});
