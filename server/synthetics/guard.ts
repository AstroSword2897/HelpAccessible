import { timingSafeEqual } from "node:crypto";
import type { Request } from "express";
import { isSyntheticEmail } from "@shared/synthetics/email";

export function isSyntheticsEnabled(): boolean {
  const v = process.env.SYNTHETICS_ENABLED?.trim().toLowerCase();
  return v === "1" || v === "true" || v === "on";
}

export function syntheticsSharedSecret(): string | null {
  return process.env.SYNTHETICS_SHARED_SECRET?.trim() || null;
}

function secretsEqual(provided: string, expected: string): boolean {
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/**
 * May this request skip captcha and rate limits? Only when it carries the synthetics secret AND acts for a synthetic
 * account (docs/security/CAPTCHA.md, sweep B-5). The account is the signed-in one when there is a session; otherwise
 * (sign-up, login, password reset) the email in the body. A body email never overrides a session. Before this, the
 * secret alone lifted every limit and the captcha for any account, so whoever held it could guess real families'
 * passwords without limit.
 */
export function syntheticRequestBypassesCaptcha(req: Request): boolean {
  if (!requireSyntheticsSecret(req)) return false;
  if (req.sessionUser) return isSyntheticEmail(req.sessionUser.email);
  const bodyEmail: unknown = (req.body as { email?: unknown } | undefined)?.email;
  return typeof bodyEmail === "string" && isSyntheticEmail(bodyEmail);
}

/** The internal synthetics routes (lease, provision): the secret is the whole check, no account involved. */
export function requireSyntheticsSecret(req: Request): boolean {
  if (!isSyntheticsEnabled()) return false;
  const expected = syntheticsSharedSecret();
  const provided = req.get("x-synthetic-secret")?.trim();
  if (!expected || !provided) return false;
  return secretsEqual(provided, expected);
}
