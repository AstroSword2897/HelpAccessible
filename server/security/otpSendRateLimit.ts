/**
 * Limits how often a given email can trigger a password-reset OTP send (abuse / cost control).
 * Keyed by normalized email; applies even when no account exists (anti-enumeration friendly).
 * Requires Redis outside automated tests — no in-process fallback in real runtimes.
 */
import { redisConsumeRateLimit } from "./rateLimitRedis";

const windows = new Map<string, { count: number; resetAt: number }>();

const WINDOW_MS = 10 * 60 * 1000; // 10 minutes
const MAX_SENDS = 3;
const KEY_PREFIX = "otp-send";

function isAutomatedTestRuntime(): boolean {
  return process.env.NODE_ENV === "test" || Boolean(process.env.VITEST);
}

function consumeInProcess(emailKey: string): { ok: true } | { ok: false; retryAfterSec: number } {
  const now = Date.now();
  let entry = windows.get(emailKey);
  if (!entry || entry.resetAt < now) {
    entry = { count: 0, resetAt: now + WINDOW_MS };
    windows.set(emailKey, entry);
  }
  if (entry.count >= MAX_SENDS) {
    return { ok: false, retryAfterSec: Math.ceil((entry.resetAt - now) / 1000) };
  }
  entry.count += 1;
  return { ok: true };
}

export type OtpSendRateLimitResult =
  | { ok: true }
  | { ok: false; retryAfterSec: number }
  | { ok: false; unavailable: true };

export async function checkOtpSendRateLimit(email: string): Promise<OtpSendRateLimitResult> {
  const emailKey = email.toLowerCase().trim();
  const redisKey = `${KEY_PREFIX}:${emailKey}`;
  const redisResult = await redisConsumeRateLimit({
    key: redisKey,
    windowMs: WINDOW_MS,
    max: MAX_SENDS,
  });
  if (redisResult) {
    return redisResult.allowed
      ? { ok: true }
      : { ok: false, retryAfterSec: redisResult.retryAfterSec };
  }
  if (isAutomatedTestRuntime()) {
    return consumeInProcess(emailKey);
  }
  return { ok: false, unavailable: true };
}

/** Tests only */
export function resetOtpSendRateLimitForTests(): void {
  if (process.env.NODE_ENV !== "test" && !process.env.VITEST) {
    throw new Error("resetOtpSendRateLimitForTests is only for tests");
  }
  windows.clear();
}
