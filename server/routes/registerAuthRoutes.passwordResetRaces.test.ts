/** @vitest-environment node */
/**
 * SP-5 / audit F-21, F-22. Requests that arrive together must not beat the reset-code attempt limit, and one reset
 * token must set one password. Memory reads are made to return a snapshot after a delay, as Postgres does, so the
 * check-then-act gaps the old routes had are visible here.
 */
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { server as mswServer } from "../../test/setup";
import { resetStorageForTests, storage } from "../storage";
import { hashPassword } from "../auth";
import { hashToken } from "../security/token";
import { resetRateLimitStateForTests } from "../security/rateLimit";
import { withRealSessionApp } from "./childModeTestHarness";
import { registerAuthRoutes } from "./registerAuthRoutes";

const MAX_OTP_ATTEMPTS = 5;
const WRONG_GUESSES = 9;
const DB_ROUND_TRIP_MS = 5;
const TOO_MANY = "Too many incorrect attempts";
const INVALID_CODE = "Invalid or expired verification code.";
const CORRECT_CODE = "999999";
const NEW_PASSWORD = "New-Password-456!";

/** Makes reads behave like Postgres: a round trip, then a copy that later writes can't change. */
function snapshotReads(): () => void {
  const s = storage as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>;
  const originals = {
    getPasswordResetOtpForUser: s.getPasswordResetOtpForUser,
    getPasswordResetByTokenHash: s.getPasswordResetByTokenHash,
  };
  // The copy is taken when the query runs; the round trip happens after it, as with a real query.
  const delayedCopy = (read: (...args: unknown[]) => Promise<unknown>) => async (...args: unknown[]) => {
    const row = await read.apply(storage, args);
    const snapshot = row && typeof row === "object" ? { ...(row as object) } : row;
    await new Promise((resolve) => setTimeout(resolve, DB_ROUND_TRIP_MS));
    return snapshot;
  };
  s.getPasswordResetOtpForUser = delayedCopy(originals.getPasswordResetOtpForUser);
  s.getPasswordResetByTokenHash = delayedCopy(originals.getPasswordResetByTokenHash);
  return () => {
    s.getPasswordResetOtpForUser = originals.getPasswordResetOtpForUser;
    s.getPasswordResetByTokenHash = originals.getPasswordResetByTokenHash;
  };
}

beforeAll(() => mswServer.close());
afterAll(() => mswServer.listen({ onUnhandledRequest: "error" }));
beforeEach(() => {
  resetStorageForTests();
  resetRateLimitStateForTests();
});

async function seedUserWithCode(email: string) {
  const user = await storage.createUser({
    email,
    passwordHash: await hashPassword("Old-Password-123!"),
    name: "Parent",
    role: "caregiver",
  });
  await storage.createPasswordResetOtp({
    userId: user.id,
    otpHash: hashToken(CORRECT_CODE),
    expiresAt: new Date(Date.now() + 600_000),
  });
  return user;
}

describe("verify-reset-otp: parallel guesses (F-21)", () => {
  it("compares at most the allowed number of guesses when nine arrive together", async () => {
    // Arrange
    const email = `f21-${Math.random()}@example.test`;
    await seedUserWithCode(email);
    const restore = snapshotReads();
    try {
      await withRealSessionApp(registerAuthRoutes, async ({ request }) => {
        const guesses = Array.from({ length: WRONG_GUESSES }, (_, i) => String(100_000 + i));

        // Act
        const responses = await Promise.all(
          guesses.map((otp) => request("POST", "/api/auth/verify-reset-otp", { email, otp })),
        );

        // Assert
        const messages = responses.map((r) => String((r.json as { message?: string }).message ?? ""));
        const compared = messages.filter((m) => m.startsWith(INVALID_CODE)).length;
        const refused = messages.filter((m) => m.startsWith(TOO_MANY)).length;
        expect(compared).toBe(MAX_OTP_ATTEMPTS);
        expect(refused).toBe(WRONG_GUESSES - MAX_OTP_ATTEMPTS);
      });
    } finally {
      restore();
    }
  });

  it("refuses a correct code once the attempts are used up", async () => {
    // Arrange
    const email = `f21-after-${Math.random()}@example.test`;
    await seedUserWithCode(email);
    await withRealSessionApp(registerAuthRoutes, async ({ request }) => {
      for (let i = 0; i < MAX_OTP_ATTEMPTS; i += 1) {
        await request("POST", "/api/auth/verify-reset-otp", { email, otp: String(100_000 + i) });
      }

      // Act
      const late = await request("POST", "/api/auth/verify-reset-otp", { email, otp: CORRECT_CODE });

      // Assert
      expect(late.status).toBe(400);
      expect(String((late.json as { message?: string }).message)).toContain(TOO_MANY);
    });
  });
});

describe("reset-password: one token, one password (F-22)", () => {
  it("lets exactly one of two simultaneous requests with the same token succeed", async () => {
    // Arrange
    const email = `f22-${Math.random()}@example.test`;
    const user = await seedUserWithCode(email);
    const rawToken = randomBytes(32).toString("hex");
    await storage.createPasswordResetToken({
      userId: user.id,
      tokenHash: hashToken(rawToken),
      expiresAt: new Date(Date.now() + 600_000),
    });
    const restore = snapshotReads();
    try {
      await withRealSessionApp(registerAuthRoutes, async ({ request }) => {
        // Act
        const responses = await Promise.all([
          request("POST", "/api/auth/reset-password", { token: rawToken, newPassword: NEW_PASSWORD }),
          request("POST", "/api/auth/reset-password", { token: rawToken, newPassword: NEW_PASSWORD }),
        ]);

        // Assert
        expect(responses.filter((r) => r.status === 200)).toHaveLength(1);
        expect(responses.filter((r) => r.status === 400)).toHaveLength(1);
      });
    } finally {
      restore();
    }
  });
});
