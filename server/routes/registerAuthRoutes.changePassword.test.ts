/** @vitest-environment node */
/**
 * E2E-009 / AUDIT-004 (reproduced live): changing the password left every other session signed in. Now it signs
 * them all out and gives the browser that made the change a fresh session. Real sessions, real cookies.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { server as mswServer } from "../../test/setup";
import { resetStorageForTests, storage } from "../storage";
import { hashPassword } from "../auth";
import { resetRateLimitStateForTests } from "../security/rateLimit";
import { withRealSessionApp } from "./childModeTestHarness";
import { registerAuthRoutes } from "./registerAuthRoutes";

const OLD = "Old-Password-123!";
const NEW = "New-Password-456!";

beforeAll(() => mswServer.close());
afterAll(() => mswServer.listen({ onUnhandledRequest: "error" }));
beforeEach(() => {
  resetStorageForTests();
  resetRateLimitStateForTests();
});

describe("change password signs out the other sessions (E2E-009)", () => {
  it("revokes every other session and keeps the changer signed in with a new session", async () => {
    const user = await storage.createUser({ email: `cp-${Math.random()}@example.test`, passwordHash: await hashPassword(OLD), name: "Parent", role: "caregiver" });
    await withRealSessionApp(registerAuthRoutes, async ({ request, loginAs }) => {
      const mine = await loginAs(user);
      const someoneElse = await loginAs(user);
      expect((await request("GET", "/api/auth/me", undefined, someoneElse)).status).toBe(200);

      const changed = await request("POST", "/api/auth/change-password", { currentPassword: OLD, newPassword: NEW }, mine);
      expect(changed.status).toBe(200);

      expect((await request("GET", "/api/auth/me", undefined, someoneElse)).status).toBe(401);
      expect((await request("GET", "/api/auth/me", undefined, mine)).status).toBe(401);
      const fresh = (changed.setCookie ?? []).map((c) => c.split(";")[0]).find((c) => /=[^;]+/.test(c) && !c.endsWith("="));
      expect(fresh, "a new session cookie").toBeDefined();
      const meAgain = await request("GET", "/api/auth/me", undefined, fresh);
      expect(meAgain.status).toBe(200);
      expect((meAgain.json.user as { email: string }).email).toBe(user.email);
    });
  });

  it("a wrong current password changes nothing and signs nobody out", async () => {
    const user = await storage.createUser({ email: `cp-${Math.random()}@example.test`, passwordHash: await hashPassword(OLD), name: "Parent", role: "caregiver" });
    await withRealSessionApp(registerAuthRoutes, async ({ request, loginAs }) => {
      const mine = await loginAs(user);
      const other = await loginAs(user);
      const refused = await request("POST", "/api/auth/change-password", { currentPassword: "Wrong-Password-1!", newPassword: NEW }, mine);
      expect(refused.status).toBe(400);
      expect(refused.json.message).toBe("Current password is incorrect.");
      expect((await request("GET", "/api/auth/me", undefined, other)).status).toBe(200);
    });
  });
});
