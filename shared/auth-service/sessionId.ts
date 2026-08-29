import { createHash } from "node:crypto";

/**
 * Log-only correlation id for a session cookie.
 * Full SHA-512/256 (256-bit) base64url — no truncation.
 * Distinct from DB `hashToken` (sha256 hex) used for session storage lookup.
 */
export function hashSessionToken(token: string): string {
  return createHash("sha512-256").update(token, "utf8").digest("base64url");
}
