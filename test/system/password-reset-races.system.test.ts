/** @vitest-environment node */
/**
 * SP-5 / audit F-21, F-22 on real Postgres. Concurrent statements must give the same answers the memory store does:
 * at most MAX_OTP_ATTEMPTS claims per code, and one consumption per reset token.
 * Needs DATABASE_URL pointing at a disposable database.
 */
import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pool } from "../../server/db";
import { DatabaseStorage } from "../../server/storage";

const MAX_OTP_ATTEMPTS = 5;
const hasDatabase = Boolean(process.env.DATABASE_URL?.trim());
const describeDb = hasDatabase ? describe : describe.skip;

describeDb("password reset races on Postgres (F-21, F-22)", () => {
  const storage = new DatabaseStorage();

  beforeAll(async () => {
    await pool.query("SELECT 1");
  });
  afterAll(async () => {
    await pool.end().catch(() => undefined);
  });

  async function seedUser() {
    return storage.createUser({
      email: `reset-race-${randomUUID()}@example.com`,
      passwordHash: "h",
      name: "Reset Race",
      role: "caregiver",
    });
  }

  it("grants at most MAX_OTP_ATTEMPTS claims when nine arrive at once", async () => {
    // Arrange
    const user = await seedUser();
    const { id } = await storage.createPasswordResetOtp({
      userId: user.id,
      otpHash: "a".repeat(64),
      expiresAt: new Date(Date.now() + 600_000),
    });

    // Act
    const results = await Promise.all(
      Array.from({ length: 9 }, () => storage.claimPasswordResetOtpAttempt(id, MAX_OTP_ATTEMPTS)),
    );

    // Assert
    expect(results.filter(Boolean)).toHaveLength(MAX_OTP_ATTEMPTS);
    expect((await storage.getPasswordResetOtpForUser(user.id))?.attempts).toBe(MAX_OTP_ATTEMPTS);
  });

  it("lets exactly one of two simultaneous consumptions of one token win", async () => {
    // Arrange
    const user = await seedUser();
    const tokenHash = randomBytes(32).toString("hex");
    await storage.createPasswordResetToken({
      userId: user.id,
      tokenHash,
      expiresAt: new Date(Date.now() + 600_000),
    });

    // Act
    const now = new Date();
    const [a, b] = await Promise.all([
      storage.consumePasswordResetToken(tokenHash, now),
      storage.consumePasswordResetToken(tokenHash, now),
    ]);

    // Assert
    expect([a, b].filter(Boolean)).toEqual([{ userId: user.id }]);
    expect(await storage.getPasswordResetByTokenHash(tokenHash)).toBeUndefined();
  });

  it("does not consume an expired token", async () => {
    // Arrange
    const user = await seedUser();
    const tokenHash = randomBytes(32).toString("hex");
    await storage.createPasswordResetToken({
      userId: user.id,
      tokenHash,
      expiresAt: new Date(Date.now() - 1_000),
    });

    // Act
    const consumed = await storage.consumePasswordResetToken(tokenHash, new Date());

    // Assert
    expect(consumed).toBeUndefined();
  });
});
