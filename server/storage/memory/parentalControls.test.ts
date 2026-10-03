import { describe, expect, it } from "vitest";
import { MemoryStorage } from "../MemoryStorage";
import { PARENTAL_PIN_MAX_FAILED_ATTEMPTS } from "@shared/parentalControls";

describe("memory parentalControls", () => {
  it("setParentalPin creates then updates without touching pinLockEnabled", async () => {
    const store = new MemoryStorage();
    const user = await store.createUser({
      email: `pc-${Date.now()}@ex.com`,
      passwordHash: "h",
      name: "Caregiver",
      role: "caregiver",
    });

    expect(await store.getParentalControls(user.id)).toBeNull();

    const created = await store.setParentalPin(user.id, "hash-1");
    expect(created.pinHash).toBe("hash-1");
    expect(created.pinLockEnabled).toBe(false);
    expect(created.failedAttempts).toBe(0);

    await store.setParentalPinLockEnabled(user.id, true);
    const changedPin = await store.setParentalPin(user.id, "hash-2");
    expect(changedPin.pinHash).toBe("hash-2");
    expect(changedPin.pinLockEnabled).toBe(true); // unaffected by a PIN change
  });

  it("failure count increments and locks out at the threshold; success resets", async () => {
    const store = new MemoryStorage();
    const user = await store.createUser({
      email: `pc-lock-${Date.now()}@ex.com`,
      passwordHash: "h",
      name: "Caregiver",
      role: "caregiver",
    });
    await store.setParentalPin(user.id, "hash");

    for (let i = 1; i < PARENTAL_PIN_MAX_FAILED_ATTEMPTS; i++) {
      const row = await store.recordParentalPinFailure(user.id);
      expect(row!.failedAttempts).toBe(i);
      expect(row!.lockedUntil).toBeNull();
    }
    const lockedRow = await store.recordParentalPinFailure(user.id);
    expect(lockedRow!.failedAttempts).toBe(PARENTAL_PIN_MAX_FAILED_ATTEMPTS);
    expect(lockedRow!.lockedUntil).toBeInstanceOf(Date);
    expect(lockedRow!.lockedUntil!.getTime()).toBeGreaterThan(Date.now());

    const reset = await store.recordParentalPinSuccess(user.id);
    expect(reset!.failedAttempts).toBe(0);
    expect(reset!.lockedUntil).toBeNull();
  });

  it("usage counters are per (childId, date) and accumulate independently", async () => {
    const store = new MemoryStorage();
    const user = await store.createUser({
      email: `pc-usage-${Date.now()}@ex.com`,
      passwordHash: "h",
      name: "Caregiver",
      role: "caregiver",
    });
    const child = await store.createChildProfile({
      userId: user.id,
      name: "Kid",
      avatar: "a.png",
      theme: "calm",
      complexityLevel: 1,
      interfaceType: "hybrid",
      sensoryPreferences: { sound: true, vibration: true, visualFeedback: true },
    });

    expect(await store.getChildScreenTimeUsage(child.id, "2026-01-01")).toBeNull();

    await store.incrementChildScreenTimeUsage(child.id, "2026-01-01", 1);
    const afterTwoTicks = await store.incrementChildScreenTimeUsage(child.id, "2026-01-01", 1);
    expect(afterTwoTicks.activeMinutes).toBe(2);

    // A different day is a separate row — no bleed-over.
    const nextDay = await store.getChildScreenTimeUsage(child.id, "2026-01-02");
    expect(nextDay).toBeNull();

    const granted = await store.grantExtraScreenTimeMinutes(child.id, "2026-01-01", 15);
    expect(granted.activeMinutes).toBe(2);
    expect(granted.extraMinutesGranted).toBe(15);
  });
});

describe("grantExtraScreenTimeMinutes override window", () => {
  it("starts a 15-minute override and extends a running one", async () => {
    const { MemoryStorage } = await import("../MemoryStorage");
    const mem = new MemoryStorage();
    const before = Date.now();
    const first = await mem.grantExtraScreenTimeMinutes(1, "2026-09-27", 15);
    const firstUntil = first.overrideUntil!.getTime();
    expect(firstUntil).toBeGreaterThanOrEqual(before + 15 * 60_000);
    const second = await mem.grantExtraScreenTimeMinutes(1, "2026-09-27", 15);
    expect(second.overrideUntil!.getTime()).toBe(firstUntil + 15 * 60_000);
    expect(second.extraMinutesGranted).toBe(30);
  });
});
