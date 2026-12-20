/** @vitest-environment node */
// Sweep B-5 (docs/security/CAPTCHA.md): the synthetics secret lifts the captcha and the rate limits only for a
// synthetic account. A real family's account is challenged and limited even when the secret is sent.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { server as mswServer } from "../../test/setup";
import { resetStorageForTests, storage } from "../storage";
import { resetRateLimitStateForTests } from "../security/rateLimit";
import { hashPassword } from "../auth";
import { withRealSessionApp } from "./childModeTestHarness";
import { registerAuthRoutes } from "./registerAuthRoutes";

vi.mock("../passwordResetEmail", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../passwordResetEmail")>();
  return {
    ...actual,
    getPasswordResetMailServiceStatus: () => ({ configured: true, provider: "smtp", reason: null }),
    sendPasswordResetOtpEmail: vi.fn(async () => ({
      ok: true,
      provider: "smtp",
      accepted: ["x"],
      rejected: [],
      providerMessageId: "m1",
      providerLastEvent: "accepted",
      detail: null,
    })),
  };
});
vi.mock("../security/otpSendRateLimit", () => ({ checkOtpSendRateLimit: async () => ({ ok: true }) }));

const SECRET = "synthetic-secret-for-tests-0001";
const WITH_SECRET = { "X-Synthetic-Secret": SECRET };
const AUTH_LIMIT = 10; // authRateLimit: 10 per 15 minutes per IP
// Each login verifies a password hash; under the full parallel suite eleven of them can take longer than 5 s.
const HASHING_TEST_TIMEOUT_MS = 20_000;
const saved = { ...process.env };

beforeAll(() => mswServer.close());
afterAll(() => mswServer.listen({ onUnhandledRequest: "error" }));
beforeEach(() => {
  resetStorageForTests();
  resetRateLimitStateForTests();
  process.env.SYNTHETICS_ENABLED = "1";
  process.env.SYNTHETICS_SHARED_SECRET = SECRET;
  delete process.env.REQUIRE_CAPTCHA;
  delete process.env.RECAPTCHA_SECRET_KEY;
  delete process.env.RECAPTCHA_V2_SECRET_KEY;
});
afterEach(() => {
  process.env = { ...saved };
});

const rand = () => Math.random().toString(36).slice(2);

async function account(email: string) {
  return storage.createUser({ email, passwordHash: await hashPassword("Correct-Horse-9-battery"), name: "P", role: "caregiver" });
}

describe("captcha: the secret skips it only for a synthetic account", () => {
  beforeEach(() => {
    process.env.REQUIRE_CAPTCHA = "1"; // required with no key configured: every non-bypassed request is refused (400)
  });

  it("login with a real family's email and the secret is still refused by the captcha", async () => {
    const real = await account(`parent-${rand()}@example.org`);
    await withRealSessionApp(registerAuthRoutes, async ({ request }) => {
      const res = await request("POST", "/api/auth/login", { email: real.email, password: "Correct-Horse-9-battery" }, undefined, WITH_SECRET);
      expect(res.status).toBe(400);
      expect(res.setCookie).toEqual([]);
    });
  });

  it("login with a synthetic account and the secret skips the captcha and signs in", async () => {
    const synthetic = await account(`su-${rand()}@synthetic.auxel.test`);
    await withRealSessionApp(registerAuthRoutes, async ({ request }) => {
      const res = await request("POST", "/api/auth/login", { email: synthetic.email, password: "Correct-Horse-9-battery" }, undefined, WITH_SECRET);
      expect(res.status).toBe(200);
    });
  });

  it("forgot-password for a real email with the secret is refused by the captcha; a synthetic email is not", async () => {
    await withRealSessionApp(registerAuthRoutes, async ({ request }) => {
      const realRes = await request("POST", "/api/auth/forgot-password", { email: `parent-${rand()}@example.org` }, undefined, WITH_SECRET);
      expect(realRes.status).toBe(400);
      const synRes = await request("POST", "/api/auth/forgot-password", { email: `su-${rand()}@synthetic.auxel.test` }, undefined, WITH_SECRET);
      expect(synRes.status).toBe(200);
    });
  });

  it("sign-up of a real email with the secret is refused by the captcha and creates no account", async () => {
    const email = `new-${rand()}@example.org`;
    await withRealSessionApp(registerAuthRoutes, async ({ request }) => {
      const res = await request("POST", "/api/auth/signup", { email, password: "Correct-Horse-9-battery" }, undefined, WITH_SECRET);
      expect(res.status).toBe(400);
    });
    expect(await storage.getUserByEmail(email)).toBeUndefined();
  });
});

describe("rate limits: the secret lifts them only for a synthetic account", { timeout: HASHING_TEST_TIMEOUT_MS }, () => {
  it("password guessing against a real family's account with the secret hits 429 after the limit", async () => {
    const real = await account(`parent-${rand()}@example.org`);
    await withRealSessionApp(registerAuthRoutes, async ({ request }) => {
      const statuses: number[] = [];
      for (let i = 0; i <= AUTH_LIMIT; i++) {
        statuses.push((await request("POST", "/api/auth/login", { email: real.email, password: `wrong-${i}` }, undefined, WITH_SECRET)).status);
      }
      expect(statuses.slice(0, AUTH_LIMIT)).toEqual(Array(AUTH_LIMIT).fill(401));
      expect(statuses[AUTH_LIMIT]).toBe(429);
    });
  });

  it("a synthetic account with the secret is not limited", async () => {
    const synthetic = await account(`su-${rand()}@synthetic.auxel.test`);
    await withRealSessionApp(registerAuthRoutes, async ({ request }) => {
      // AUTH_LIMIT + 1 requests: the last is exactly where a limited account gets 429.
      for (let i = 0; i <= AUTH_LIMIT; i++) {
        const res = await request("POST", "/api/auth/login", { email: synthetic.email, password: `wrong-${i}` }, undefined, WITH_SECRET);
        expect(res.status).toBe(401);
      }
    });
  });

  it("a signed-in real account cannot escape the limit by naming a synthetic email in the body", async () => {
    const real = await account(`parent-${rand()}@example.org`);
    await withRealSessionApp(registerAuthRoutes, async ({ request, loginAs }) => {
      const cookie = await loginAs(real);
      const body = { currentPassword: "wrong", newPassword: "Another-Horse-9-battery", email: "su-001@synthetic.auxel.test" };
      const statuses: number[] = [];
      for (let i = 0; i <= AUTH_LIMIT; i++) {
        statuses.push((await request("POST", "/api/auth/change-password", body, cookie, WITH_SECRET)).status);
      }
      expect(statuses.slice(0, AUTH_LIMIT)).toEqual(Array(AUTH_LIMIT).fill(400));
      expect(statuses[AUTH_LIMIT]).toBe(429);
    });
  });
});
// Task (PR #306): B-5 rate-limit tests no longer time out under the full suite.
