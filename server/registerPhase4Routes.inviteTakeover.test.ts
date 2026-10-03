/** @vitest-environment node */
/**
 * F-01 regression: a caregiver must not be able to turn a therapist invite into a session for an
 * existing therapist account. Previously GET /api/therapist/invites returned the plaintext token
 * and accept minted a session for the existing account with any password.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { server as mswServer } from "../test/setup";
import { storage, resetStorageForTests } from "./storage";
import type { MemoryStorage } from "./storage";
import { generateInviteToken } from "./therapistAuth";
import { registerPhase4Routes } from "./registerPhase4Routes";
import { resetRateLimitStateForTests } from "./security/rateLimit";
import { withRealSessionApp } from "./routes/childModeTestHarness";

type NewUser = Parameters<MemoryStorage["createUser"]>[0];

async function setup() {
  const caregiver = await storage.createUser({
    email: `cg-${Date.now()}-${Math.random()}@ex.com`,
    passwordHash: "x",
    name: "Caregiver",
    role: "caregiver",
  });
  const child = await storage.createChildProfile({
    userId: caregiver.id,
    name: "Kid",
    avatar: "a.png",
    theme: "calm",
    complexityLevel: 1,
    interfaceType: "hybrid",
  });
  const therapist = await storage.createUser({
    email: `th-${Date.now()}-${Math.random()}@ex.com`,
    passwordHash: "x",
    name: "Existing Therapist",
    role: "therapist",
  } as NewUser);
  return { caregiver, child, therapist };
}

async function invite(caregiverId: number, childId: number, email: string) {
  const { token, tokenHash } = generateInviteToken();
  const row = await storage.createTherapistInvite({
    token,
    tokenHash,
    caregiverId,
    childId,
    inviteeEmail: email,
    expiresAt: new Date(Date.now() + 86_400_000),
  });
  return { token, id: row.id };
}

const register = (app: Parameters<typeof registerPhase4Routes>[0]) => registerPhase4Routes(app, storage);

beforeAll(() => mswServer.close());
afterAll(() => mswServer.listen({ onUnhandledRequest: "error" }));
beforeEach(() => {
  resetStorageForTests();
  resetRateLimitStateForTests();
});

describe("therapist invites — F-01 takeover regression", () => {
  it("never returns the invite token or its hash from the caregiver list", async () => {
    const { caregiver, child, therapist } = await setup();
    await invite(caregiver.id, child.id, therapist.email);
    await withRealSessionApp(register, async ({ request, loginAs }) => {
      const res = await request("GET", "/api/therapist/invites", undefined, await loginAs(caregiver));
      expect(res.status).toBe(200);
      const invites = res.json.invites as Record<string, unknown>[];
      expect(invites).toHaveLength(1);
      expect(invites[0]).not.toHaveProperty("token");
      expect(invites[0]).not.toHaveProperty("tokenHash");
      expect(invites[0]).toMatchObject({ inviteeEmail: therapist.email, status: "pending" });
    });
  });

  it("rejects accept for an existing therapist when not signed in (401) or signed in as someone else (403)", async () => {
    const { caregiver, child, therapist } = await setup();
    const { token, id } = await invite(caregiver.id, child.id, therapist.email);
    await withRealSessionApp(register, async ({ request, loginAs }) => {
      const anon = await request("POST", "/api/therapist/invites/accept", { token, password: "AttackerChosen#9999" });
      expect(anon.status).toBe(401);
      expect(anon.json).toMatchObject({ error: { code: "LOGIN_REQUIRED" } });

      const asCaregiver = await request(
        "POST",
        "/api/therapist/invites/accept",
        { token, password: "AttackerChosen#9999" },
        await loginAs(caregiver),
      );
      expect(asCaregiver.status).toBe(403);
      expect(asCaregiver.json).toMatchObject({ error: { code: "WRONG_ACCOUNT" } });
    });
    expect(await storage.getTherapistChildLink(therapist.id, child.id)).toBeUndefined();
    expect((await storage.getTherapistInviteById(id))?.status).toBe("pending");
  });

  it("links the child when the invited therapist accepts while signed in, without a password", async () => {
    const { caregiver, child, therapist } = await setup();
    const { token, id } = await invite(caregiver.id, child.id, therapist.email);
    await withRealSessionApp(register, async ({ request, loginAs }) => {
      const res = await request("POST", "/api/therapist/invites/accept", { token }, await loginAs(therapist));
      expect(res.status).toBe(200);
      expect(res.json).toMatchObject({ therapistId: therapist.id, childId: child.id });
    });
    expect((await storage.getTherapistChildLink(therapist.id, child.id))?.status).toBe("active");
    expect((await storage.getTherapistInviteById(id))?.status).toBe("accepted");
  });

  it("still creates a new therapist account from an invite, and requires a password for it", async () => {
    const { caregiver, child } = await setup();
    const email = `new-th-${Date.now()}@ex.com`;
    const { token } = await invite(caregiver.id, child.id, email);
    await withRealSessionApp(register, async ({ request }) => {
      expect((await request("POST", "/api/therapist/invites/accept", { token })).status).toBe(400);
      const res = await request("POST", "/api/therapist/invites/accept", { token, password: "NewTherapist#2026" });
      expect(res.status).toBe(200);
    });
    const created = await storage.getUserByEmail(email);
    expect(created?.role).toBe("therapist");
    expect(await storage.getTherapistChildLink(created!.id, child.id)).toBeDefined();
  });

  it("accepts a token exactly once under concurrent submissions", async () => {
    const { caregiver, child, therapist } = await setup();
    const { token } = await invite(caregiver.id, child.id, therapist.email);
    await withRealSessionApp(register, async ({ request, loginAs }) => {
      const cookie = await loginAs(therapist);
      const results = await Promise.all(
        Array.from({ length: 4 }, () => request("POST", "/api/therapist/invites/accept", { token }, cookie)),
      );
      expect(results.filter((r) => r.status === 200)).toHaveLength(1);
      expect(results.filter((r) => r.status === 422)).toHaveLength(3);
    });
    const links = await storage.listTherapistChildLinksForTherapist(therapist.id);
    expect(links.filter((l) => l.childId === child.id)).toHaveLength(1);
  });

  it("rate-limits invite accept", async () => {
    await withRealSessionApp(register, async ({ request }) => {
      const bogus = { token: "0".repeat(48) };
      const statuses: number[] = [];
      for (let i = 0; i < 11; i += 1) statuses.push((await request("POST", "/api/therapist/invites/accept", bogus)).status);
      expect(statuses.slice(0, 10).every((s) => s === 422)).toBe(true);
      expect(statuses[10]).toBe(429);
    });
  });
});
