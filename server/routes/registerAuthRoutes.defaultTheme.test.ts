/** @vitest-environment node */
/**
 * Owner decision 2026-10-28: a new child starts on the Playful theme, not Calm. The caregiver can still pick Calm in
 * Configuration; a child's saved choice is never changed.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { server as mswServer } from "../../test/setup";
import { resetStorageForTests, storage } from "../storage";
import { hashPassword } from "../auth";
import { resetRateLimitStateForTests } from "../security/rateLimit";
import { DEFAULT_CHILD_THEME } from "@shared/schema";
import { withRealSessionApp } from "./childModeTestHarness";
import { registerAuthRoutes } from "./registerAuthRoutes";

beforeAll(() => mswServer.close());
afterAll(() => mswServer.listen({ onUnhandledRequest: "error" }));
beforeEach(() => {
  resetStorageForTests();
  resetRateLimitStateForTests();
});

describe("a new child's theme (owner decision 2026-10-28)", () => {
  it("the default is Playful", () => {
    expect(DEFAULT_CHILD_THEME).toBe("playful");
  });

  it("sign-up creates the first child on Playful", async () => {
    const email = `theme-${Math.random()}@example.test`;
    await withRealSessionApp(registerAuthRoutes, async ({ request }) => {
      const res = await request("POST", "/api/auth/signup", { email, password: "Theme-Password-123!", name: "Parent" });
      expect(res.status).toBeLessThan(300);
    });
    const user = await storage.getUserByEmail(email);
    const [child] = await storage.getChildProfilesByUserId(user!.id);
    expect(child.theme).toBe("playful");
  });

  it("adding a child creates it on Playful", async () => {
    const user = await storage.createUser({ email: `add-${Math.random()}@example.test`, passwordHash: await hashPassword("Theme-Password-123!"), name: "Parent", role: "caregiver" });
    await withRealSessionApp(registerAuthRoutes, async ({ request, loginAs }) => {
      const session = await loginAs(user);
      const res = await request("POST", "/api/children", { name: "Second" }, session);
      expect(res.status).toBeLessThan(300);
    });
    const children = await storage.getChildProfilesByUserId(user.id);
    expect(children.find((c) => c.name === "Second")?.theme).toBe("playful");
  });

  it("a child created without a theme gets Playful from storage", async () => {
    const user = await storage.createUser({ email: `st-${Math.random()}@example.test`, passwordHash: "h", name: "P", role: "caregiver" });
    const child = await storage.createChildProfile({ userId: user.id, name: "Kid", avatar: "a.png", complexityLevel: 1, interfaceType: "hybrid" } as never);
    expect(child.theme).toBe("playful");
  });
});
