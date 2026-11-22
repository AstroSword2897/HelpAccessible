/** @vitest-environment node */
// SEC-07: a failed password-reset email must not write the caregiver's email address to production logs.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { server as mswServer } from "../../test/setup";
import { resetStorageForTests, storage } from "../storage";
import { resetRateLimitStateForTests } from "../security/rateLimit";
import { withRealSessionApp } from "./childModeTestHarness";
import { registerAuthRoutes } from "./registerAuthRoutes";
import { logger } from "../log";

vi.mock("../passwordResetEmail", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../passwordResetEmail")>();
  return {
    ...actual,
    getPasswordResetMailServiceStatus: () => ({ configured: true, provider: "smtp" }),
    sendPasswordResetOtpEmail: vi.fn(async () => ({
      ok: false,
      provider: "smtp",
      accepted: [],
      rejected: [],
      providerMessageId: null,
      providerLastEvent: null,
      detail: "transport refused",
      failureReason: "transport_error",
    })),
  };
});
vi.mock("../security/otpSendRateLimit", () => ({ checkOtpSendRateLimit: async () => ({ ok: true }) }));

beforeAll(() => mswServer.close());
afterAll(() => mswServer.listen({ onUnhandledRequest: "error" }));
beforeEach(() => {
  resetStorageForTests();
  resetRateLimitStateForTests();
});
afterEach(() => vi.restoreAllMocks());

describe("forgot-password mail failure log (SEC-07)", () => {
  it("logs the user id, never the email address", async () => {
    const email = `reset-${Math.random().toString(36).slice(2)}@example.test`;
    const user = await storage.createUser({ email, passwordHash: "x", name: "Parent", role: "caregiver" });
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const loggerError = vi.spyOn(logger, "error");

    await withRealSessionApp(registerAuthRoutes, async ({ request }) => {
      await request("POST", "/api/auth/forgot-password", { email });
    });

    const everything = JSON.stringify([...consoleError.mock.calls, ...loggerError.mock.calls]);
    expect(everything).not.toContain(email);
    expect(loggerError).toHaveBeenCalledWith(
      expect.objectContaining({ event_type: "password_reset_mail_failed", userId: user.id }),
      expect.any(String),
    );
  });
});
