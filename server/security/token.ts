/**
 * Session token security:
 * - Raw 32-byte random token is returned to the client (in a cookie).
 * - Only SHA-256(token) is stored in the database.
 * - A DB leak cannot be used to hijack sessions.
 */
import { randomBytes, createHash } from "crypto";

export function generateToken(): string {
  return randomBytes(32).toString("hex");
}

export function hashToken(rawToken: string): string {
  return createHash("sha256").update(rawToken).digest("hex");
}
