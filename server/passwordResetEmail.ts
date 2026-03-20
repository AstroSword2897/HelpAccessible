/**
 * Optional Resend integration for password-reset emails.
 * If RESEND_API_KEY / EMAIL_FROM are unset, callers should log the link in dev instead.
 */
export async function sendPasswordResetEmail(to: string, resetUrl: string): Promise<void> {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!key || !from) return;

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from,
      to: [to],
      subject: "Reset your AuXel password",
      html: `<p>Someone requested a password reset for your AuXel account.</p>
<p><a href="${resetUrl}">Reset password</a></p>
<p>If you didn’t ask for this, you can ignore this email.</p>
<p>This link expires in 1 hour.</p>`,
    }),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    console.error("[password reset] Resend error:", res.status, text);
  }
}
