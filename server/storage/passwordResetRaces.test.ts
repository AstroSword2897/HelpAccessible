import { beforeEach, describe, expect, it } from "vitest";
import { MemoryStorage, resetStorageForTests } from "./index";

const MAX_ATTEMPTS = 5;

async function seedOtp(storage: MemoryStorage) {
  const user = await storage.createUser({
    email: `reset-race-${Math.random()}@example.com`,
    passwordHash: "x".repeat(64),
    name: "Reset User",
    role: "caregiver",
  });
  const { id } = await storage.createPasswordResetOtp({
    userId: user.id,
    otpHash: "a".repeat(64),
    expiresAt: new Date(Date.now() + 120_000),
  });
  return { userId: user.id, otpId: id };
}

describe("claimPasswordResetOtpAttempt (F-21)", () => {
  beforeEach(() => resetStorageForTests());

  it("grants exactly MAX_ATTEMPTS claims and refuses the next one", async () => {
    // Arrange
    const storage = new MemoryStorage();
    const { otpId } = await seedOtp(storage);

    // Act
    const results: boolean[] = [];
    for (let i = 0; i < MAX_ATTEMPTS + 1; i += 1) {
      results.push(await storage.claimPasswordResetOtpAttempt(otpId, MAX_ATTEMPTS));
    }

    // Assert
    expect(results).toEqual([true, true, true, true, true, false]);
  });

  it("grants only MAX_ATTEMPTS when nine claims arrive at once", async () => {
    // Arrange
    const storage = new MemoryStorage();
    const { userId, otpId } = await seedOtp(storage);

    // Act
    const results = await Promise.all(
      Array.from({ length: 9 }, () => storage.claimPasswordResetOtpAttempt(otpId, MAX_ATTEMPTS)),
    );

    // Assert
    expect(results.filter(Boolean)).toHaveLength(MAX_ATTEMPTS);
    const row = await storage.getPasswordResetOtpForUser(userId);
    expect(row?.attempts).toBe(MAX_ATTEMPTS);
  });

  it("refuses a claim for an unknown code", async () => {
    // Arrange
    const storage = new MemoryStorage();

    // Act
    const granted = await storage.claimPasswordResetOtpAttempt(999_999, MAX_ATTEMPTS);

    // Assert
    expect(granted).toBe(false);
  });
});

describe("consumePasswordResetToken (F-22)", () => {
  beforeEach(() => resetStorageForTests());

  async function seedToken(storage: MemoryStorage, expiresAt: Date) {
    const user = await storage.createUser({
      email: `reset-token-${Math.random()}@example.com`,
      passwordHash: "x".repeat(64),
      name: "Token User",
      role: "caregiver",
    });
    await storage.createPasswordResetToken({ userId: user.id, tokenHash: `h-${user.id}`, expiresAt });
    return { userId: user.id, tokenHash: `h-${user.id}` };
  }

  it("returns the user once and never again", async () => {
    // Arrange
    const storage = new MemoryStorage();
    const { userId, tokenHash } = await seedToken(storage, new Date(Date.now() + 600_000));

    // Act
    const first = await storage.consumePasswordResetToken(tokenHash, new Date());
    const second = await storage.consumePasswordResetToken(tokenHash, new Date());

    // Assert
    expect(first).toEqual({ userId });
    expect(second).toBeUndefined();
  });

  it("does not consume an expired token", async () => {
    // Arrange
    const storage = new MemoryStorage();
    const { tokenHash } = await seedToken(storage, new Date(Date.now() - 1_000));

    // Act
    const consumed = await storage.consumePasswordResetToken(tokenHash, new Date());

    // Assert
    expect(consumed).toBeUndefined();
  });

  it("lets exactly one of two simultaneous consumptions win", async () => {
    // Arrange
    const storage = new MemoryStorage();
    const { tokenHash } = await seedToken(storage, new Date(Date.now() + 600_000));

    // Act
    const [a, b] = await Promise.all([
      storage.consumePasswordResetToken(tokenHash, new Date()),
      storage.consumePasswordResetToken(tokenHash, new Date()),
    ]);

    // Assert
    expect([a, b].filter(Boolean)).toHaveLength(1);
  });
});
