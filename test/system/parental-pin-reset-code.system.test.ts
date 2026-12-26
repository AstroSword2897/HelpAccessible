/** @vitest-environment node */
/**
 * PIN-1 on Postgres (DatabaseStorage, migration 092): the emailed reset code swaps the PIN once, only while it is
 * unexpired and under the attempt limit; two concurrent uses of one code can't both win; a normal PIN change clears it.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DatabaseStorage, resetStorageForTests, setStorageForTests, storage } from "../../server/storage";
import { pool } from "../../server/db";
import { PARENTAL_PIN_RESET_CODE_MAX_ATTEMPTS } from "../../shared/parentalControls";

const hasDb = Boolean(process.env.DATABASE_URL?.trim());
const describeSystem = hasDb ? describe : describe.skip;

const CODE = "a".repeat(64);
const OTHER = "b".repeat(64);

async function caregiverWithPin() {
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const user = await storage.createUser({ email: `pin1-${stamp}@example.com`, passwordHash: "h", name: "C", role: "caregiver" });
  await storage.setParentalPin(user.id, "old-pin-hash");
  for (let i = 0; i < 5; i += 1) await storage.recordParentalPinFailure(user.id);
  return user;
}

const inTwoMinutes = () => new Date(Date.now() + 120_000);

describeSystem("parental PIN reset code (Postgres)", () => {
  beforeAll(() => {
    process.env.NODE_ENV = "test";
    setStorageForTests(new DatabaseStorage());
  });
  afterAll(() => resetStorageForTests());

  it("the right code swaps the PIN once and clears the lockout and the code", async () => {
    const user = await caregiverWithPin();
    await storage.setParentalPinResetCode(user.id, CODE, inTwoMinutes());

    expect(await storage.resetParentalPinWithCode(user.id, OTHER, "new", new Date())).toBeNull();
    const row = await storage.resetParentalPinWithCode(user.id, CODE, "new-pin-hash", new Date());
    expect(row).toMatchObject({
      pinHash: "new-pin-hash",
      failedAttempts: 0,
      lockedUntil: null,
      pinResetCodeHash: null,
      pinResetExpiresAt: null,
      pinResetAttempts: 0,
    });
    expect(await storage.resetParentalPinWithCode(user.id, CODE, "again", new Date())).toBeNull();
    expect((await storage.getParentalControls(user.id))?.pinHash).toBe("new-pin-hash");
  });

  it("two concurrent uses of one code: exactly one wins", async () => {
    const user = await caregiverWithPin();
    await storage.setParentalPinResetCode(user.id, CODE, inTwoMinutes());
    const results = await Promise.all([
      storage.resetParentalPinWithCode(user.id, CODE, "first", new Date()),
      storage.resetParentalPinWithCode(user.id, CODE, "second", new Date()),
    ]);
    expect(results.filter(Boolean)).toHaveLength(1);
  });

  it("refuses an expired code and one past the attempt limit", async () => {
    const user = await caregiverWithPin();
    await storage.setParentalPinResetCode(user.id, CODE, new Date(Date.now() - 1));
    expect(await storage.resetParentalPinWithCode(user.id, CODE, "new", new Date())).toBeNull();

    await storage.setParentalPinResetCode(user.id, CODE, inTwoMinutes());
    for (let i = 0; i < PARENTAL_PIN_RESET_CODE_MAX_ATTEMPTS; i += 1) {
      await storage.incrementParentalPinResetAttempts(user.id);
    }
    expect(await storage.resetParentalPinWithCode(user.id, CODE, "new", new Date())).toBeNull();
    expect((await storage.getParentalControls(user.id))?.pinHash).toBe("old-pin-hash");
  });

  it("a normal PIN change clears an outstanding code; clear empties it", async () => {
    const user = await caregiverWithPin();
    await storage.setParentalPinResetCode(user.id, CODE, inTwoMinutes());
    await storage.setParentalPin(user.id, "set-normally");
    expect(await storage.getParentalControls(user.id)).toMatchObject({ pinResetCodeHash: null, pinResetExpiresAt: null });

    await storage.setParentalPinResetCode(user.id, CODE, inTwoMinutes());
    await storage.clearParentalPinResetCode(user.id);
    expect(await storage.getParentalControls(user.id)).toMatchObject({ pinResetCodeHash: null, pinResetAttempts: 0 });
  });

  it("the database refuses a code without an expiry", async () => {
    const user = await caregiverWithPin();
    await expect(
      pool!.query("UPDATE parental_controls SET pin_reset_code_hash = $1 WHERE user_id = $2", [CODE, user.id]),
    ).rejects.toThrow(/parental_controls_pin_reset_pair_check/);
  });
});
