/** @vitest-environment node */
// docs/security/CAPTCHA.md: sign-up, login and password reset all go through one captcha check that fails closed.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { server as mswServer } from "../../test/setup";
import { resetStorageForTests, storage } from "../storage";
import { resetRateLimitStateForTests } from "../security/rateLimit";
import { withRealSessionApp } from "./childModeTestHarness";
import { registerAuthRoutes } from "./registerAuthRoutes";
import { sendPasswordResetOtpEmail } from "../passwordResetEmail";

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

const saved = { ...process.env };
const sendMail = vi.mocked(sendPasswordResetOtpEmail);

beforeAll(() => mswServer.close());
afterAll(() => mswServer.listen({ onUnhandledRequest: "error" }));
beforeEach(() => {
  resetStorageForTests();
  resetRateLimitStateForTests();
  sendMail.mockClear();
  delete process.env.REQUIRE_CAPTCHA;
  delete process.env.RECAPTCHA_SECRET_KEY;
  delete process.env.RECAPTCHA_V2_SECRET_KEY;
});
afterEach(() => {
  process.env = { ...saved };
  vi.unstubAllGlobals();
});

async function existingCaregiver() {
  const email = `cap-${Math.random().toString(36).slice(2)}@example.test`;
  await storage.createUser({ email, passwordHash: "x", name: "Parent", role: "caregiver" });
  return email;
}

/** Google's siteverify, answering for one action; every other host is a test error. */
function googleAnswersFor(action: string, score = 0.9) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (!String(url).startsWith("https://www.google.com/recaptcha/api/siteverify")) throw new Error(`unexpected fetch ${url}`);
      return new Response(JSON.stringify({ success: true, score, action }), { status: 200 });
    }),
  );
}

describe("captcha required but no key configured: every route refuses (it used to skip the check)", () => {
  beforeEach(() => {
    process.env.REQUIRE_CAPTCHA = "1";
  });

  it("sign-up returns 400 and creates no account", async () => {
    const email = `new-${Math.random().toString(36).slice(2)}@example.test`;
    await withRealSessionApp(registerAuthRoutes, async ({ request }) => {
      const res = await request("POST", "/api/auth/signup", { email, password: "Correct-Horse-9-battery" });
      expect(res.status).toBe(400);
    });
    expect(await storage.getUserByEmail(email)).toBeUndefined();
  });

  it("login returns 400 before the password is checked", async () => {
    const email = await existingCaregiver();
    await withRealSessionApp(registerAuthRoutes, async ({ request }) => {
      const res = await request("POST", "/api/auth/login", { email, password: "anything-at-all" });
      expect(res.status).toBe(400);
      expect(String(res.json.message)).toMatch(/reCAPTCHA/);
    });
  });

  it("forgot-password returns 400 and sends no mail", async () => {
    const email = await existingCaregiver();
    await withRealSessionApp(registerAuthRoutes, async ({ request }) => {
      const res = await request("POST", "/api/auth/forgot-password", { email });
      expect(res.status).toBe(400);
    });
    expect(sendMail).not.toHaveBeenCalled();
  });
});

describe("forgot-password checks a v3 token for its own action", () => {
  beforeEach(() => {
    process.env.RECAPTCHA_SECRET_KEY = "v3-secret";
  });

  it("a token for the forgot_password action sends the code", async () => {
    googleAnswersFor("forgot_password");
    const email = await existingCaregiver();
    await withRealSessionApp(registerAuthRoutes, async ({ request }) => {
      const res = await request("POST", "/api/auth/forgot-password", { email, recaptchaToken: "tok" });
      expect(res.status).toBe(200);
    });
    expect(sendMail).toHaveBeenCalledTimes(1);
  });

  it("a token minted for login is refused and no mail is sent", async () => {
    googleAnswersFor("login");
    const email = await existingCaregiver();
    await withRealSessionApp(registerAuthRoutes, async ({ request }) => {
      const res = await request("POST", "/api/auth/forgot-password", { email, recaptchaToken: "tok" });
      expect(res.status).toBe(400);
    });
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("a refused token gives the same answer for an address with no account (reveals nothing)", async () => {
    googleAnswersFor("login");
    await withRealSessionApp(registerAuthRoutes, async ({ request }) => {
      const known = await request("POST", "/api/auth/forgot-password", { email: await existingCaregiver(), recaptchaToken: "t" });
      const unknown = await request("POST", "/api/auth/forgot-password", { email: "nobody@example.test", recaptchaToken: "t" });
      expect([unknown.status, unknown.json]).toEqual([known.status, known.json]);
      expect(known.status).toBe(400);
    });
  });
});

describe("captcha not required and no key: the routes work as before", () => {
  it("forgot-password sends the code without a token", async () => {
    const email = await existingCaregiver();
    await withRealSessionApp(registerAuthRoutes, async ({ request }) => {
      const res = await request("POST", "/api/auth/forgot-password", { email });
      expect(res.status).toBe(200);
    });
    expect(sendMail).toHaveBeenCalledTimes(1);
  });
});
