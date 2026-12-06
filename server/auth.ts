/**
 * Auth helpers: password hashing (argon2id with scrypt verify fallback) + reCAPTCHA.
 */
export {
  hashPassword,
  hashPasswordScryptLegacy,
  isLegacyScryptPasswordHash,
  needsPasswordRehash,
  verifyPassword,
} from "./security/password";

const RECAPTCHA_VERIFY_URL = "https://www.google.com/recaptcha/api/siteverify";

/** Captcha is required in production, or whenever REQUIRE_CAPTCHA is forced. */
function captchaIsRequired(): boolean {
  if (process.env.NODE_ENV === "production") return true;
  return process.env.REQUIRE_CAPTCHA === "1" || process.env.REQUIRE_CAPTCHA?.trim().toLowerCase() === "true";
}

/** Production (and REQUIRE_CAPTCHA) must have a verify secret configured. */
export function assertCaptchaPolicy(): void {
  if (!captchaIsRequired()) return;
  if (!process.env.RECAPTCHA_SECRET_KEY?.trim()) {
    throw new Error(
      "Production requires RECAPTCHA_SECRET_KEY (set REQUIRE_CAPTCHA=0 is ignored in production). Signup/login fail-closed without it.",
    );
  }
}

/** Google's siteverify takes only `secret` and `response`; the action is checked on what comes back. */
const RECAPTCHA_TIMEOUT_MS = 5_000;
const RECAPTCHA_MIN_SCORE = 0.5;

type SiteVerifyResponse = { success: boolean; score?: number; action?: string; "error-codes"?: string[] };

async function verifyRecaptcha(secret: string, response: string): Promise<SiteVerifyResponse> {
  const res = await fetch(RECAPTCHA_VERIFY_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ secret, response }).toString(),
    signal: AbortSignal.timeout(RECAPTCHA_TIMEOUT_MS),
  });
  return (await res.json()) as SiteVerifyResponse;
}

/** Why a v3 answer is refused for `action`, or null when it passes. */
function v3Problem(data: SiteVerifyResponse, action: string): string | null {
  if (!data.success) return data["error-codes"]?.[0] ?? "captcha_failed";
  if (data.action !== action) return "action_mismatch";
  if (data.score == null || data.score < RECAPTCHA_MIN_SCORE) return "low_score";
  return null;
}

export type CaptchaResult = { ok: true } | { ok: false; reason: string };

/**
 * The one captcha decision for every route (docs/security/CAPTCHA.md §2). Routes call this unconditionally (after
 * the synthetics bypass) and never look at the environment themselves, so a missing key fails closed when captcha
 * is required.
 */
export async function verifyCaptcha(input: {
  action: string;
  v3Token: string | undefined;
  v2Token?: string | undefined;
  checkV2?: boolean;
}): Promise<CaptchaResult> {
  const v3Secret = process.env.RECAPTCHA_SECRET_KEY?.trim();
  const v2Secret = process.env.RECAPTCHA_V2_SECRET_KEY?.trim();
  if (!v3Secret && captchaIsRequired()) return { ok: false, reason: "captcha_not_configured" };
  try {
    if (v3Secret) {
      const problem = v3Problem(await verifyRecaptcha(v3Secret, input.v3Token ?? ""), input.action);
      if (problem) return { ok: false, reason: problem };
    }
    if (v2Secret && input.checkV2) {
      const data = await verifyRecaptcha(v2Secret, input.v2Token ?? "");
      if (!data.success) return { ok: false, reason: "v2_checkbox_failed" };
    }
  } catch {
    return { ok: false, reason: "verify_failed" };
  }
  return { ok: true };
}
