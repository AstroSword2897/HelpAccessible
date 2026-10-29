import crypto from "node:crypto";

/** Generates a cryptographically random 48-hex-char invite token. */
export function generateInviteToken(): { token: string; tokenHash: string } {
  const token = crypto.randomBytes(24).toString("hex");
  const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
  return { token, tokenHash };
}

/**
 * SEC-2: what the NOT NULL, UNIQUE `therapist_invites.token` column holds. Never the token itself: the token is a
 * bearer credential and acceptance needs only its hash. This value is not redeemable (its hash matches no row).
 */
export function inviteTokenColumnValue(tokenHash: string): string {
  return `hash-only:${tokenHash}`;
}

/** Constant-time comparison to prevent timing attacks on token lookup. */
export function verifyInviteToken(candidate: string, storedHash: string): boolean {
  const candidateHash = crypto.createHash("sha256").update(candidate).digest("hex");
  try {
    return crypto.timingSafeEqual(Buffer.from(candidateHash, "hex"), Buffer.from(storedHash, "hex"));
  } catch {
    return false;
  }
}
