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
