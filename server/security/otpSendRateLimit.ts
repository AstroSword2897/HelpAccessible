/**
 * Limits how often a given email can trigger a password-reset OTP send (abuse / cost control).
 * Keyed by normalized email; applies even when no account exists (anti-enumeration friendly).
 * Uses Redis when available (shared across replicas); otherwise in-process. Redis errors fall back locally.
 */
import { redisConsumeRateLimit } from "./rateLimitRedis";

const windows = new Map<string, { count: number; resetAt: number }>();

const WINDOW_MS = 10 * 60 * 1000; // 10 minutes
const MAX_SENDS = 3;
const KEY_PREFIX = "otp-send";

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

export async function checkOtpSendRateLimit(
  email: string,
): Promise<{ ok: true } | { ok: false; retryAfterSec: number }> {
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
  return consumeInProcess(emailKey);
}

/** Tests only */
export function resetOtpSendRateLimitForTests(): void {
  if (process.env.NODE_ENV !== "test" && !process.env.VITEST) {
    throw new Error("resetOtpSendRateLimitForTests is only for tests");
  }
  windows.clear();
}
