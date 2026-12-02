/** @vitest-environment node */
// Audit 2026-12-02 (P1): only a caregiver may create a child profile. A therapist used to be able to create one
// under their own account, because the route checked only that someone was signed in.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { server as mswServer } from "../../test/setup";
import { resetStorageForTests, storage } from "../storage";
import { resetRateLimitStateForTests } from "../security/rateLimit";
import { getRuntimeSessionStore } from "../sessionStore";
import { withRealSessionApp } from "./childModeTestHarness";
import { registerAuthRoutes } from "./registerAuthRoutes";

beforeAll(() => mswServer.close());
afterAll(() => mswServer.listen({ onUnhandledRequest: "error" }));
beforeEach(() => {
  resetStorageForTests();
  resetRateLimitStateForTests();
});

async function signedIn(role: "caregiver" | "therapist") {
  const user = await storage.createUser({ email: `${role}-${Math.random().toString(36).slice(2)}@example.test`, passwordHash: "x", name: role, role });
  const store = getRuntimeSessionStore();
  const session = await store.createSession({ id: user.id, email: user.email, name: user.name, role });
  return { user, cookie: `${store.cookieName}=${session.token}` };
}

describe("POST /api/children (create child)", () => {
  it("refuses a therapist with 403 and creates nothing", async () => {
    const { user, cookie } = await signedIn("therapist");
    await withRealSessionApp(registerAuthRoutes, async ({ request }) => {
      const res = await request("POST", "/api/children", { name: "Not mine" }, cookie);
      expect(res.status).toBe(403);
    });
    expect(await storage.getChildProfilesByUserId(user.id)).toEqual([]);
  });

  it("lets a caregiver create a child on their own account", async () => {
    const { user, cookie } = await signedIn("caregiver");
    await withRealSessionApp(registerAuthRoutes, async ({ request }) => {
      const res = await request("POST", "/api/children", { name: "Sam" }, cookie);
      expect(res.status).toBe(201);
    });
    expect((await storage.getChildProfilesByUserId(user.id)).map((c) => c.name)).toEqual(["Sam"]);
  });

  it("refuses an anonymous request with 401", async () => {
    await withRealSessionApp(registerAuthRoutes, async ({ request }) => {
      expect((await request("POST", "/api/children", { name: "x" })).status).toBe(401);
    });
  });
});
