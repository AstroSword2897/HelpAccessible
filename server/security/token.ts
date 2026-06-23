/**
 * Session token security:
 * - Raw 32-byte random token is returned to the client (in a cookie).
 * - Only SHA-256(token) is stored in the database.
 * - A DB leak cannot be used to hijack sessions.
 */
import { randomBytes, createHash, randomInt, timingSafeEqual } from "crypto";

export function generateToken(): string {
  return randomBytes(32).toString("hex");
}

export function hashToken(rawToken: string): string {
  return createHash("sha256").update(rawToken, "utf8").digest("hex");
}

/** 6-digit numeric OTP for password reset (cryptographically secure). */
export function generatePasswordResetOtp(): string {
  return randomInt(100_000, 1_000_000).toString();
}

/** Constant-time compare of two SHA-256 hex digests (e.g. hashed OTP). */
export function hashDigestsEqual(aHex: string, bHex: string): boolean {
  if (aHex.length !== bHex.length || aHex.length !== 64) return false;
  try {
    return timingSafeEqual(Buffer.from(aHex, "hex"), Buffer.from(bHex, "hex"));
  } catch {
    return false;
  }
}
