import { scryptSync, randomBytes, timingSafeEqual } from "crypto";

const SALT_LEN = 16;
const KEY_LEN = 64;

export function hashPassword(password: string): string {
  const salt = randomBytes(SALT_LEN);
  const hash = scryptSync(password, salt, KEY_LEN);
  return `${salt.toString("hex")}.${hash.toString("hex")}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(".");
  if (parts.length !== 2) return false;
  const [saltHex, hashHex] = parts;
  const salt = Buffer.from(saltHex, "hex");
  const hash = scryptSync(password, salt, KEY_LEN);
  const storedHash = Buffer.from(hashHex, "hex");
  return hash.length === storedHash.length && timingSafeEqual(hash, storedHash);
}

const RECAPTCHA_VERIFY_URL = "https://www.google.com/recaptcha/api/siteverify";

async function verifyRecaptcha(secret: string, response: string, action?: string) {
  const res = await fetch(RECAPTCHA_VERIFY_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ secret, response, ...(action && { action }) }).toString(),
  });
  return (await res.json()) as { success: boolean; score?: number; "error-codes"?: string[] };
}

export async function verifyRecaptchaV3(
  token: string,
  action?: string
): Promise<{ success: boolean; score?: number; error?: string }> {
  const secret = process.env.RECAPTCHA_SECRET_KEY;
  if (!secret) return { success: true };
  try {
    const data = await verifyRecaptcha(secret, token, action);
    if (!data.success) return { success: false, error: data["error-codes"]?.[0] };
    if (action && data.score != null && data.score < 0.5) return { success: false, error: "low_score" };
    return { success: true, score: data.score };
  } catch {
    return { success: false, error: "verify_failed" };
  }
}

export async function verifyRecaptchaV2(token: string): Promise<{ success: boolean; error?: string }> {
  const secret = process.env.RECAPTCHA_V2_SECRET_KEY;
  if (!secret) return { success: true };
  try {
    const data = await verifyRecaptcha(secret, token);
    return { success: !!data.success, error: data["error-codes"]?.[0] };
  } catch {
    return { success: false, error: "verify_failed" };
  }
}
