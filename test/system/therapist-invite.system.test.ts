/** @vitest-environment node */
/**
 * Gate V (F-01): therapist invite takeover regression on the durable path — Postgres via
 * DatabaseStorage (explicit-column invite list, transactional accept) and the real session store
 * (Redis when REDIS_URL is set). Keep accept calls per file under authRateLimit's 10/15min/IP.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DatabaseStorage, resetStorageForTests, setStorageForTests, storage } from "../../server/storage";
import type { MemoryStorage } from "../../server/storage";
import { generateInviteToken } from "../../server/therapistAuth";
import { registerPhase4Routes } from "../../server/registerPhase4Routes";
import { withRealSessionApp } from "../../server/routes/childModeTestHarness";

const hasDb = Boolean(process.env.DATABASE_URL?.trim());
const describeSystem = hasDb ? describe : describe.skip;

describeSystem("therapist invite takeover regression (Postgres + real session store)", () => {
  beforeAll(() => {
    process.env.NODE_ENV = "test";
    setStorageForTests(new DatabaseStorage());
  });
  afterAll(() => resetStorageForTests());

  async function family(label: string) {
    const stamp = `${label}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const caregiver = await storage.createUser({
      email: `inv-cg-${stamp}@example.com`,
      passwordHash: "hash",
      name: "Caregiver",
      role: "caregiver",
    });
    const child = await storage.createChildProfile({
      userId: caregiver.id,
      name: `inv-child-${stamp}`,
      avatar: "child.png",
      theme: "calm",
      complexityLevel: 1,
      interfaceType: "hybrid",
    });
    const therapist = await storage.createUser({
      email: `inv-th-${stamp}@example.com`,
      passwordHash: "hash",
      name: "Existing Therapist",
      role: "therapist",
    } as Parameters<MemoryStorage["createUser"]>[0]);
    const { token, tokenHash } = generateInviteToken();
    const invite = await storage.createTherapistInvite({
      token,
      tokenHash,
      caregiverId: caregiver.id,
      childId: child.id,
      inviteeEmail: therapist.email,
      expiresAt: new Date(Date.now() + 86_400_000),
    });
    return { caregiver, child, therapist, token, inviteId: invite.id };
  }

  const register = (app: Parameters<typeof registerPhase4Routes>[0]) => registerPhase4Routes(app, storage);

  it("does not leak the token and does not let a caregiver accept for an existing therapist", async () => {
    const f = await family("takeover");
    await withRealSessionApp(register, async ({ request, loginAs }) => {
      const cookie = await loginAs(f.caregiver);
      const list = await request("GET", "/api/therapist/invites", undefined, cookie);
      expect(list.status).toBe(200);
      const [item] = list.json.invites as Record<string, unknown>[];
      expect(item).not.toHaveProperty("token");
      expect(item).not.toHaveProperty("tokenHash");

      const attempt = await request(
        "POST",
        "/api/therapist/invites/accept",
        { token: f.token, password: "AttackerChosen#9999" },
        cookie,
      );
      expect(attempt.status).toBe(403);
    });
    expect(await storage.getTherapistChildLink(f.therapist.id, f.child.id)).toBeUndefined();
    expect((await storage.getTherapistInviteById(f.inviteId))?.status).toBe("pending");
  });

  it("accepts exactly once for the signed-in invited therapist under concurrency", async () => {
    const f = await family("race");
    await withRealSessionApp(register, async ({ request, loginAs }) => {
      const cookie = await loginAs(f.therapist);
      const results = await Promise.all(
        Array.from({ length: 4 }, () => request("POST", "/api/therapist/invites/accept", { token: f.token }, cookie)),
      );
      expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    });
    const links = (await storage.listTherapistChildLinksForTherapist(f.therapist.id)).filter(
      (l) => l.childId === f.child.id,
    );
    expect(links).toHaveLength(1);
    expect((await storage.getTherapistInviteById(f.inviteId))?.status).toBe("accepted");
  });
});
