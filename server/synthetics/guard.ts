import { timingSafeEqual } from "node:crypto";
import type { Request } from "express";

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

/** Staging-only: Playwright sets X-Synthetic-Secret so login/signup can skip captcha. */
export function syntheticRequestBypassesCaptcha(req: Request): boolean {
  if (!isSyntheticsEnabled()) return false;
  const expected = syntheticsSharedSecret();
  const provided = req.get("x-synthetic-secret")?.trim();
  if (!expected || !provided) return false;
  return secretsEqual(provided, expected);
}

export function requireSyntheticsSecret(req: Request): boolean {
  if (!isSyntheticsEnabled()) return false;
  const expected = syntheticsSharedSecret();
  const provided = req.get("x-synthetic-secret")?.trim();
  if (!expected || !provided) return false;
  return secretsEqual(provided, expected);
}
