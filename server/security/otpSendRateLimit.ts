/**
 * Limits how often a given email can trigger a password-reset OTP send (abuse / cost control).
 * Keyed by normalized email; applies even when no account exists (anti-enumeration friendly).
 */
const windows = new Map<string, { count: number; resetAt: number }>();

const WINDOW_MS = 10 * 60 * 1000; // 10 minutes
const MAX_SENDS = 3;

export function checkOtpSendRateLimit(email: string): { ok: true } | { ok: false; retryAfterSec: number } {
  const key = email.toLowerCase().trim();
  const now = Date.now();
  let entry = windows.get(key);
  if (!entry || entry.resetAt < now) {
    entry = { count: 0, resetAt: now + WINDOW_MS };
    windows.set(key, entry);
  }
  if (entry.count >= MAX_SENDS) {
    return { ok: false, retryAfterSec: Math.ceil((entry.resetAt - now) / 1000) };
  }
  entry.count += 1;
  return { ok: true };
}

/** Tests only */
export function resetOtpSendRateLimitForTests(): void {
  if (process.env.NODE_ENV !== "test") {
    throw new Error("resetOtpSendRateLimitForTests is only for tests");
  }
  windows.clear();
}
