import { describe, expect, it } from "vitest";
import {
  isWithinAllowedWindow,
  normalizeScreenTimeSettings,
  computeScreenTimeStatus,
  currentUsageDate,
  currentHHMM,
} from "./parentalControls";

describe("isWithinAllowedWindow", () => {
  it("no window configured → always allowed", () => {
    expect(isWithinAllowedWindow("13:00", null, null)).toBe(true);
  });

  it("same-day window", () => {
    expect(isWithinAllowedWindow("09:00", "08:00", "20:00")).toBe(true);
    expect(isWithinAllowedWindow("07:59", "08:00", "20:00")).toBe(false);
    expect(isWithinAllowedWindow("20:00", "08:00", "20:00")).toBe(false); // end exclusive
  });

  it("overnight wrap (start > end spans midnight)", () => {
    expect(isWithinAllowedWindow("23:30", "20:00", "07:00")).toBe(true);
    expect(isWithinAllowedWindow("02:00", "20:00", "07:00")).toBe(true);
    expect(isWithinAllowedWindow("12:00", "20:00", "07:00")).toBe(false);
  });

  it("degenerate window (start === end) is treated as no restriction", () => {
    expect(isWithinAllowedWindow("00:00", "10:00", "10:00")).toBe(true);
  });
});

describe("normalizeScreenTimeSettings", () => {
  it("defaults on invalid/missing input", () => {
    expect(normalizeScreenTimeSettings(null)).toEqual({
      enabled: false,
      dailyLimitMinutes: null,
      windowStart: null,
      windowEnd: null,
    });
    expect(normalizeScreenTimeSettings(undefined)).toEqual({
      enabled: false,
      dailyLimitMinutes: null,
      windowStart: null,
      windowEnd: null,
    });
  });

  it("clamps daily limit into [0, 1440] and rounds", () => {
    expect(normalizeScreenTimeSettings({ dailyLimitMinutes: -5 }).dailyLimitMinutes).toBe(0);
    expect(normalizeScreenTimeSettings({ dailyLimitMinutes: 99999 }).dailyLimitMinutes).toBe(1440);
    expect(normalizeScreenTimeSettings({ dailyLimitMinutes: 30.6 }).dailyLimitMinutes).toBe(31);
  });

  it("requires both windowStart and windowEnd together, else clears both", () => {
    expect(
      normalizeScreenTimeSettings({ windowStart: "08:00", windowEnd: "20:00" }),
    ).toMatchObject({ windowStart: "08:00", windowEnd: "20:00" });
    expect(normalizeScreenTimeSettings({ windowStart: "08:00" })).toMatchObject({
      windowStart: null,
      windowEnd: null,
    });
    expect(normalizeScreenTimeSettings({ windowStart: "not-a-time", windowEnd: "20:00" })).toMatchObject({
      windowStart: null,
      windowEnd: null,
    });
  });
});

describe("computeScreenTimeStatus", () => {
  const enabledNoLimits = { enabled: true, dailyLimitMinutes: null, windowStart: null, windowEnd: null };

  it("disabled settings never lock", () => {
    const status = computeScreenTimeStatus(
      { enabled: false, dailyLimitMinutes: 1, windowStart: null, windowEnd: null },
      { activeMinutes: 999, extraMinutesGranted: 0 },
      new Date(),
    );
    expect(status).toEqual({ locked: false, reason: null, remainingMinutesToday: null });
  });

  it("no daily limit and no window → never locks", () => {
    expect(computeScreenTimeStatus(enabledNoLimits, null, new Date())).toEqual({
      locked: false,
      reason: null,
      remainingMinutesToday: null,
    });
  });

  it("locks once usage reaches the daily cap", () => {
    const settings = { enabled: true, dailyLimitMinutes: 30, windowStart: null, windowEnd: null };
    const under = computeScreenTimeStatus(settings, { activeMinutes: 29, extraMinutesGranted: 0 }, new Date());
    expect(under).toEqual({ locked: false, reason: null, remainingMinutesToday: 1 });

    const atCap = computeScreenTimeStatus(settings, { activeMinutes: 30, extraMinutesGranted: 0 }, new Date());
    expect(atCap).toEqual({ locked: true, reason: "daily_limit", remainingMinutesToday: 0 });
  });

  it("extraMinutesGranted raises the effective cap", () => {
    const settings = { enabled: true, dailyLimitMinutes: 30, windowStart: null, windowEnd: null };
    const status = computeScreenTimeStatus(settings, { activeMinutes: 30, extraMinutesGranted: 15 }, new Date());
    expect(status).toEqual({ locked: false, reason: null, remainingMinutesToday: 15 });
  });

  it("curfew lock takes precedence over an unreached daily cap", () => {
    const settings = { enabled: true, dailyLimitMinutes: 100, windowStart: "20:00", windowEnd: "07:00" };
    const midday = new Date();
    midday.setHours(12, 0, 0, 0);
    const status = computeScreenTimeStatus(settings, { activeMinutes: 0, extraMinutesGranted: 0 }, midday);
    expect(status).toEqual({ locked: true, reason: "outside_window", remainingMinutesToday: null });
  });
});

describe("currentUsageDate / currentHHMM", () => {
  it("format YYYY-MM-DD and HH:MM from a Date", () => {
    const d = new Date(2026, 2, 5, 9, 7, 0); // March 5, 2026, 09:07 local
    expect(currentUsageDate(d)).toBe("2026-03-05");
    expect(currentHHMM(d)).toBe("09:07");
  });
});
