/** @vitest-environment node */
/**
 * SEC-2: a therapist invite's token is a bearer credential. It travels only in the emailed link; the stored row holds
 * its hash and a non-secret column value, so reading the table cannot accept an invite. The emailed token still works.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { server as mswServer } from "../test/setup";
import { storage, resetStorageForTests } from "./storage";
import { registerPhase4Routes } from "./registerPhase4Routes";
import { resetRateLimitStateForTests } from "./security/rateLimit";
import { withRealSessionApp } from "./routes/childModeTestHarness";

const sent = vi.hoisted(() => ({ urls: [] as string[] }));
vi.mock("./crisisEmail", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./crisisEmail")>()),
  sendTherapistInviteEmail: vi.fn(async (args: { inviteUrl: string }) => {
    sent.urls.push(args.inviteUrl);
  }),
}));

const register = (app: Parameters<typeof registerPhase4Routes>[0]) => registerPhase4Routes(app, storage);

beforeAll(() => mswServer.close());
afterAll(() => mswServer.listen({ onUnhandledRequest: "error" }));
beforeEach(() => {
  resetStorageForTests();
  resetRateLimitStateForTests();
  sent.urls = [];
});

async function family() {
  const caregiver = await storage.createUser({ email: `cg-${Math.random()}@ex.com`, passwordHash: "x", name: "Caregiver", role: "caregiver" });
  const child = await storage.createChildProfile({ userId: caregiver.id, name: "Kid", avatar: "a.png", theme: "calm", complexityLevel: 1, interfaceType: "hybrid" });
  return { caregiver, child };
}

describe("therapist invite tokens at rest (SEC-2)", () => {
  it("stores no token: the emailed token accepts, the stored column value does not", async () => {
    const { caregiver, child } = await family();
    const invitee = `new-therapist-${Math.random()}@ex.com`;
    await withRealSessionApp(register, async ({ request, loginAs }) => {
      const created = await request("POST", "/api/therapist/invites", { childId: child.id, email: invitee }, await loginAs(caregiver));
      expect(created.status).toBe(201);
      const inviteId = created.json.inviteId as number;

      await vi.waitFor(() => expect(sent.urls).toHaveLength(1));
      const token = new URL(sent.urls[0]).searchParams.get("token")!;
      expect(token).toMatch(/^[0-9a-f]{48}$/);

      const row = await storage.getTherapistInviteById(inviteId);
      expect(row?.token).toBe(`hash-only:${row?.tokenHash}`);
      expect(JSON.stringify(row)).not.toContain(token);

      // Nothing read from the row can be used: neither stored value is even a well-formed token (48 hex)...
      for (const stored of [row!.token, row!.tokenHash]) {
        const res = await request("POST", "/api/therapist/invites/accept", { token: stored, password: "Therapist#Strong1" });
        expect(res.status, stored).toBe(400);
        expect(res.json).toMatchObject({ error: { code: "VALIDATION_ERROR" } });
      }
      // ...and a well-formed token that was not issued finds no invite.
      const unissued = await request("POST", "/api/therapist/invites/accept", { token: "0".repeat(48), password: "Therapist#Strong1" });
      expect(unissued.status).toBe(422);
      expect(unissued.json).toMatchObject({ error: { code: "INVALID_TOKEN" } });

      const withEmailedToken = await request("POST", "/api/therapist/invites/accept", { token, password: "Therapist#Strong1" });
      expect(withEmailedToken.status).toBe(200);
      expect(withEmailedToken.json).toMatchObject({ childId: child.id });
    });
  });
});
