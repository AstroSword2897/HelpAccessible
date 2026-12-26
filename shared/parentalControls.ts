import { PASSWORD_RESET_OTP_MINUTES, PASSWORD_RESET_OTP_TTL_MS } from "./passwordReset";
import { DEFAULT_SCREEN_TIME_SETTINGS, type ScreenTimeSettings } from "./schema";

const HHMM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function isValidHHMM(value: unknown): value is string {
  return typeof value === "string" && HHMM_RE.test(value);
}

function toMinutesSinceMidnight(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

/**
 * Curfew check. Handles overnight wraps (start > end spans midnight, e.g. 20:00-07:00).
 * A degenerate window (start === end) is treated as "no restriction" rather than "always locked".
 * Uses server wall-clock time — no per-user/child timezone exists in the schema (v1 limitation).
 */
export function isWithinAllowedWindow(
  nowHHMM: string,
  windowStart: string | null,
  windowEnd: string | null,
): boolean {
  if (!windowStart || !windowEnd) return true;
  const now = toMinutesSinceMidnight(nowHHMM);
  const start = toMinutesSinceMidnight(windowStart);
  const end = toMinutesSinceMidnight(windowEnd);
  if (start === end) return true;
  if (start < end) return now >= start && now < end;
  return now >= start || now < end;
}

/**
 * Plain-language preview of an allowed-times window for the settings screen, so a window entered
 * backwards (e.g. "20:00 to 07:00" meant as bedtime) is obvious before it is saved.
 */
export function describeAllowedWindow(windowStart: string | null, windowEnd: string | null): string {
  if (!isValidHHMM(windowStart) || !isValidHHMM(windowEnd)) return "No time-of-day restriction.";
  if (windowStart === windowEnd) return "No time-of-day restriction (start and end are the same).";
  const span = (toMinutesSinceMidnight(windowEnd) - toMinutesSinceMidnight(windowStart) + 1440) % 1440;
  const hours = Math.floor(span / 60);
  const mins = span % 60;
  const length = mins ? `${hours}h ${mins}m` : `${hours}h`;
  return `Tablet usable ${windowStart}–${windowEnd} (${length} a day). Quiet time (locked): ${windowEnd}–${windowStart}.`;
}

/** "HH:MM" for the current instant, server-local time. */
export function currentHHMM(now: Date): string {
  return `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
}

/** "YYYY-MM-DD" for the current instant, server-local time — the day boundary for usage rows. */
export function currentUsageDate(now: Date): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function normalizeScreenTimeSettings(raw: unknown): ScreenTimeSettings {
  const base: ScreenTimeSettings = { ...DEFAULT_SCREEN_TIME_SETTINGS };
  if (raw == null || typeof raw !== "object") return base;
  const o = raw as Record<string, unknown>;

  if (typeof o.enabled === "boolean") base.enabled = o.enabled;

  if (typeof o.dailyLimitMinutes === "number" && Number.isFinite(o.dailyLimitMinutes)) {
    base.dailyLimitMinutes = Math.max(0, Math.min(24 * 60, Math.round(o.dailyLimitMinutes)));
  } else {
    base.dailyLimitMinutes = null;
  }

  const start = isValidHHMM(o.windowStart) ? o.windowStart : null;
  const end = isValidHHMM(o.windowEnd) ? o.windowEnd : null;
  if (start && end) {
    base.windowStart = start;
    base.windowEnd = end;
  } else {
    base.windowStart = null;
    base.windowEnd = null;
  }

  return base;
}

export type ScreenTimeLockReason = "daily_limit" | "outside_window";

export type ScreenTimeStatus = {
  locked: boolean;
  reason: ScreenTimeLockReason | null;
  remainingMinutesToday: number | null;
};

/** Pure decision function shared by the usage-tick, status, and grant endpoints. */
export function computeScreenTimeStatus(
  settings: ScreenTimeSettings,
  usage: { activeMinutes: number; extraMinutesGranted: number; overrideUntil?: Date | null } | null,
  now: Date,
): ScreenTimeStatus {
  const status = computeScheduledStatus(settings, usage, now);
  if (!status.locked) return status;
  // A caregiver's "+15 more minutes" unlocks either lock reason (quiet time included) until it ends.
  const overrideUntil = usage?.overrideUntil ? new Date(usage.overrideUntil).getTime() : 0;
  if (overrideUntil > now.getTime()) {
    return { locked: false, reason: null, remainingMinutesToday: Math.ceil((overrideUntil - now.getTime()) / 60_000) };
  }
  return status;
}

function computeScheduledStatus(
  settings: ScreenTimeSettings,
  usage: { activeMinutes: number; extraMinutesGranted: number } | null,
  now: Date,
): ScreenTimeStatus {
  if (!settings.enabled) {
    return { locked: false, reason: null, remainingMinutesToday: null };
  }

  if (!isWithinAllowedWindow(currentHHMM(now), settings.windowStart, settings.windowEnd)) {
    return { locked: true, reason: "outside_window", remainingMinutesToday: null };
  }

  if (settings.dailyLimitMinutes == null) {
    return { locked: false, reason: null, remainingMinutesToday: null };
  }

  const used = usage?.activeMinutes ?? 0;
  const extra = usage?.extraMinutesGranted ?? 0;
  const cap = settings.dailyLimitMinutes + extra;
  const remaining = Math.max(0, cap - used);

  if (remaining <= 0) {
    return { locked: true, reason: "daily_limit", remainingMinutesToday: 0 };
  }
  return { locked: false, reason: null, remainingMinutesToday: remaining };
}

/** PINs are a deterrent for a child holding the device, not a security boundary — 4-6 digits. */
export const PIN_PATTERN = /^\d{4,6}$/;

export const PARENTAL_PIN_MAX_FAILED_ATTEMPTS = 5;
export const PARENTAL_PIN_LOCKOUT_MS = 5 * 60 * 1000;

/**
 * PIN-1 (docs/backlog/PIN-1-forgot-pin-email-reset.md): "Forgot your PIN?" shows after this many wrong tries, or
 * while locked out. The server checks it too, so the button is never the only gate.
 */
export const PARENTAL_PIN_FORGOT_AFTER_FAILURES = 3;
/** The emailed reset code lives as long as the password-reset code (owner decision 2026-12-21: 2 minutes). */
export const PARENTAL_PIN_RESET_CODE_TTL_MS = PASSWORD_RESET_OTP_TTL_MS;
export const PARENTAL_PIN_RESET_CODE_MINUTES = PASSWORD_RESET_OTP_MINUTES;
export const PARENTAL_PIN_RESET_CODE_MAX_ATTEMPTS = 5;
export const PARENTAL_PIN_RESET_CODE_PATTERN = /^\d{6}$/;

export function isForgotPinAvailable(
  failedAttempts: number,
  lockedUntil: Date | null,
  now: Date = new Date(),
): boolean {
  if (lockedUntil && lockedUntil.getTime() > now.getTime()) return true;
  return failedAttempts >= PARENTAL_PIN_FORGOT_AFTER_FAILURES;
}
export const SCREEN_TIME_GRANT_MINUTES = 15;
