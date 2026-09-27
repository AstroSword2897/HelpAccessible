/** @vitest-environment node */
/**
 * Gate V: "+15 more minutes" on Postgres (DatabaseStorage) — the override starts, extends while
 * running, and unlocks quiet time through the same computeScreenTimeStatus the routes use.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DatabaseStorage, resetStorageForTests, setStorageForTests, storage } from "../../server/storage";
import { computeScreenTimeStatus } from "../../shared/parentalControls";

const hasDb = Boolean(process.env.DATABASE_URL?.trim());
const describeSystem = hasDb ? describe : describe.skip;

describeSystem("screen-time override (Postgres)", () => {
  beforeAll(() => {
    process.env.NODE_ENV = "test";
    setStorageForTests(new DatabaseStorage());
  });
  afterAll(() => resetStorageForTests());

  it("grant unlocks quiet time for 15 minutes and a second grant extends it", async () => {
    const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const user = await storage.createUser({ email: `st-${stamp}@example.com`, passwordHash: "h", name: "C", role: "caregiver" });
    const child = await storage.createChildProfile({
      userId: user.id,
      name: `st-${stamp}`,
      avatar: "a.png",
      theme: "calm",
      complexityLevel: 1,
      interfaceType: "hybrid",
    });
    const now = new Date();
    // Allowed window that excludes "now": starts one hour after the current hour.
    const start = `${String((now.getHours() + 1) % 24).padStart(2, "0")}:00`;
    const end = `${String((now.getHours() + 2) % 24).padStart(2, "0")}:00`;
    const settings = { enabled: true, dailyLimitMinutes: null, windowStart: start, windowEnd: end };
    expect(computeScreenTimeStatus(settings, null, now).reason).toBe("outside_window");

    const usageDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    const first = await storage.grantExtraScreenTimeMinutes(child.id, usageDate, 15);
    expect(first.overrideUntil).toBeInstanceOf(Date);
    const status = computeScreenTimeStatus(settings, first, new Date());
    expect(status.locked).toBe(false);
    expect(status.remainingMinutesToday).toBeGreaterThanOrEqual(14);

    const second = await storage.grantExtraScreenTimeMinutes(child.id, usageDate, 15);
    const extendedBy = second.overrideUntil!.getTime() - first.overrideUntil!.getTime();
    expect(Math.abs(extendedBy - 15 * 60_000)).toBeLessThan(1000);
    expect(second.extraMinutesGranted).toBe(30);
  });
});
