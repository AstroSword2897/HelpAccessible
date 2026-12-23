/** @vitest-environment node */
/**
 * F-5 / SEC-07 (docs/backlog/F-5-server-logs-through-pino.md): no email address in any reset-mail log line, in any
 * environment, and the lines go through the structured logger. Covers the two cases the production test
 * (registerAuthRoutes.resetMailLog.test.ts) does not: an accepted send outside production, and a failed send in
 * development.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { server as mswServer } from "../../test/setup";
import { resetStorageForTests, storage } from "../storage";
import { resetRateLimitStateForTests } from "../security/rateLimit";
import { withRealSessionApp } from "./childModeTestHarness";
import { registerAuthRoutes } from "./registerAuthRoutes";
import { logger } from "../log";
import { sendPasswordResetOtpEmail } from "../passwordResetEmail";

vi.mock("../passwordResetEmail", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../passwordResetEmail")>();
  return {
    ...actual,
    getPasswordResetMailServiceStatus: () => ({ configured: true, provider: "smtp" }),
    sendPasswordResetOtpEmail: vi.fn(),
  };
});
vi.mock("../security/otpSendRateLimit", () => ({ checkOtpSendRateLimit: async () => ({ ok: true }) }));

const ACCEPTED = {
  ok: true,
  provider: "smtp",
  accepted: ["x"],
  rejected: [],
  providerMessageId: "msg-1",
  providerLastEvent: null,
  detail: null,
};
const REFUSED = { ...ACCEPTED, ok: false, accepted: [], providerMessageId: null, detail: "refused", failureReason: "transport_error" };

const originalNodeEnv = process.env.NODE_ENV;

beforeAll(() => mswServer.close());
afterAll(() => mswServer.listen({ onUnhandledRequest: "error" }));
beforeEach(() => {
  resetStorageForTests();
  resetRateLimitStateForTests();
});
afterEach(() => {
  process.env.NODE_ENV = originalNodeEnv;
  vi.restoreAllMocks();
});

async function requestReset(sendResult: object, nodeEnv: string) {
  const email = `reset-${Math.random().toString(36).slice(2)}@example.test`;
  const user = await storage.createUser({ email, passwordHash: "x", name: "Parent", role: "caregiver" });
  vi.mocked(sendPasswordResetOtpEmail).mockResolvedValue(sendResult as never);
  const consoleCalls = (["log", "info", "warn", "error"] as const).map((m) =>
    vi.spyOn(console, m).mockImplementation(() => {}),
  );
  const loggerCalls = (["info", "warn", "error"] as const).map((m) => vi.spyOn(logger, m));
  process.env.NODE_ENV = nodeEnv;
  try {
    await withRealSessionApp(registerAuthRoutes, async ({ request }) => {
      await request("POST", "/api/auth/forgot-password", { email });
    });
  } finally {
    process.env.NODE_ENV = originalNodeEnv;
  }
  return { email, user, consoleCalls, loggerCalls };
}

describe("reset-mail logs carry no email address (F-5)", () => {
  it("an accepted send outside production logs the user id through the logger", async () => {
    // Act
    const { email, user, consoleCalls, loggerCalls } = await requestReset(ACCEPTED, "test");

    // Assert
    const everything = JSON.stringify([...consoleCalls, ...loggerCalls].flatMap((s) => s.mock.calls));
    expect(everything).not.toContain(email);
    expect(consoleCalls.flatMap((s) => s.mock.calls).filter((c) => String(c[0]).includes("[password reset]"))).toEqual([]);
    expect(loggerCalls[0]).toHaveBeenCalledWith(expect.objectContaining({ userId: user.id }), expect.any(String));
  });

  it("a failed send in development logs the user id through the logger", async () => {
    // Act
    const { email, user, consoleCalls, loggerCalls } = await requestReset(REFUSED, "development");

    // Assert
    const everything = JSON.stringify([...consoleCalls, ...loggerCalls].flatMap((s) => s.mock.calls));
    expect(everything).not.toContain(email);
    const warnOrError = [loggerCalls[1], loggerCalls[2]].flatMap((s) => s.mock.calls);
    expect(warnOrError.some(([fields]) => (fields as { userId?: number }).userId === user.id)).toBe(true);
  });
});
