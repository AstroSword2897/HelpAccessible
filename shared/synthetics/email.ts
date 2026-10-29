/** Reserved mailbox domain for leased synthetic users. Never a real inbox. */
export const SYNTHETIC_EMAIL_DOMAIN = "synthetic.auxel.test";

const SYNTHETIC_EMAIL_RE = new RegExp(`^[a-z0-9._+-]+@${SYNTHETIC_EMAIL_DOMAIN.replace(/\./g, "\\.")}$`, "i");

export function syntheticEmail(publicId: string): string {
  return `${publicId.toLowerCase()}@${SYNTHETIC_EMAIL_DOMAIN}`;
}

export function isSyntheticEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  return SYNTHETIC_EMAIL_RE.test(email.trim());
}

/** 1.3a: the address a fresh_signup journey signs up with; one per run, never reused. */
const SIGNUP_EMAIL_RE = new RegExp(`^signup-[0-9a-f]{24}@${SYNTHETIC_EMAIL_DOMAIN.replace(/\./g, "\\.")}$`);

export function syntheticSignupEmail(runId: string): string {
  if (!/^[0-9a-f]{24}$/.test(runId)) throw new Error("synthetic signup run id must be 24 lowercase hex characters");
  return `signup-${runId}@${SYNTHETIC_EMAIL_DOMAIN}`;
}

/** True only for the exact per-run signup form, so clean-up can never match another address. */
export function isSyntheticSignupEmail(email: string | null | undefined): boolean {
  return Boolean(email) && SIGNUP_EMAIL_RE.test(email!.trim());
}
