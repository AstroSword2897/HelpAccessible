import { describe, expect, it, beforeEach } from "vitest";
import { MemoryStorage, resetStorageForTests } from "./index";

describe("incrementPasswordResetOtpAttempts (memory)", () => {
  beforeEach(() => {
    resetStorageForTests();
  });

  it("increments attempts sequentially without losing counts", async () => {
    const storage = new MemoryStorage();
    const user = await storage.createUser({
      email: `otp-atomic-${Date.now()}@example.com`,
      passwordHash: "x".repeat(64),
      name: "OTP User",
      role: "caregiver",
    });
    const { id } = await storage.createPasswordResetOtp({
      userId: user.id,
      otpHash: "a".repeat(64),
      expiresAt: new Date(Date.now() + 120_000),
    });

    await Promise.all([
      storage.incrementPasswordResetOtpAttempts(id),
      storage.incrementPasswordResetOtpAttempts(id),
      storage.incrementPasswordResetOtpAttempts(id),
      storage.incrementPasswordResetOtpAttempts(id),
      storage.incrementPasswordResetOtpAttempts(id),
    ]);

    const row = await storage.getPasswordResetOtpForUser(user.id);
    expect(row?.attempts).toBe(5);
  });

  it("is a no-op for unknown otp ids", async () => {
    const storage = new MemoryStorage();
    await expect(storage.incrementPasswordResetOtpAttempts(999_999)).resolves.toBeUndefined();
  });
});
