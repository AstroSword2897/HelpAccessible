/**
 * Password-reset email delivery from Node.
 *
 * Transports (first configured wins):
 * 1. **SMTP** — `SMTP_HOST` / `SMTP_URL` + `EMAIL_FROM` (+ optional `SMTP_USER` / `SMTP_PASS`)
 * 2. **Resend** — `RESEND_API_KEY` + `EMAIL_FROM`
 *
 * HTML is wrapped as UTF-8 documents for reliable rendering in mail clients.
 */
import nodemailer, { type Transporter } from "nodemailer";
import { PASSWORD_RESET_OTP_MINUTES } from "@shared/passwordReset";
import { isMailgunConfigured, sendMailgunMessage } from "./mailgun";
import { isProductionEnv } from "@shared/service-auth/policy";
import { logger, withoutEmailAddresses } from "./log";

const SUBJECT_LINK = "Reset your AuXel password";
const SUBJECT_OTP = "Your AuXel verification code";

export type PasswordResetMailProvider = "mailgun" | "smtp" | "resend" | "none";
export type PasswordResetMailFailureReason =
  | "missing_from"
  | "not_configured"
  | "provider_rejected"
  | "request_failed";

export type PasswordResetMailResult =
  | {
      ok: true;
      provider: Exclude<PasswordResetMailProvider, "none">;
      accepted: string[];
      rejected: string[];
      providerMessageId: string | null;
      providerLastEvent: string | null;
      detail: string | null;
    }
  | {
      ok: false;
      provider: PasswordResetMailProvider;
      failureReason: PasswordResetMailFailureReason;
      accepted: string[];
      rejected: string[];
      providerMessageId: string | null;
      providerLastEvent: string | null;
      detail: string | null;
    };

export function getPasswordResetMailServiceStatus(): {
  configured: boolean;
  provider: PasswordResetMailProvider;
  reason: PasswordResetMailFailureReason | null;
} {
  const from = process.env.EMAIL_FROM?.trim();
  const mailgunConfigured = isMailgunConfigured();
  const smtpConfigured = Boolean(process.env.SMTP_URL?.trim() || process.env.SMTP_HOST?.trim());
  const resendConfigured = Boolean(process.env.RESEND_API_KEY?.trim());

  if (!from) {
    return { configured: false, provider: "none", reason: "missing_from" };
  }

  if (mailgunConfigured) {
    return { configured: true, provider: "mailgun", reason: null };
  }

  if (smtpConfigured) {
    return { configured: true, provider: "smtp", reason: null };
  }

  if (resendConfigured) {
    return { configured: true, provider: "resend", reason: null };
  }

  return { configured: false, provider: "none", reason: "not_configured" };
}

/** Full HTML5 document with UTF-8 — avoids mojibake for smart quotes / dashes in templates. */
export function wrapUtf8EmailHtml(innerBody: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>AuXel</title>
</head>
<body style="margin:0;padding:24px;background:#f4f8fc;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;font-size:16px;line-height:1.5;color:#111827;">
${innerBody}
</body>
</html>`;
}

function brandMarkUrl(sourceUrl: string): string | null {
  const configuredBase = process.env.PUBLIC_APP_URL?.trim().replace(/\/$/, "");
  if (configuredBase) return `${configuredBase}/auxel-logo.png`;
  try {
    return `${new URL(sourceUrl).origin}/auxel-logo.png`;
  } catch {
    return null;
  }
}

function renderEmailShell({
  eyebrow,
  title,
  intro,
  bodyHtml,
  supportHtml,
  sourceUrl,
}: {
  eyebrow: string;
  title: string;
  intro: string;
  bodyHtml: string;
  supportHtml: string;
  sourceUrl: string;
}): string {
  const mark = brandMarkUrl(sourceUrl);
  return `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
  <tr>
    <td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:640px;border-collapse:collapse;">
        <tr>
          <td style="padding:24px 0 16px 0;text-align:center;">
            ${mark
              ? `<img src="${escapeHtml(mark)}" alt="AUXEL" width="92" height="92" style="display:block;margin:0 auto 16px auto;width:92px;height:92px;">`
              : `<div style="display:inline-block;margin-bottom:16px;border-radius:22px;background:linear-gradient(135deg,#1873d4,#0ea4c1);padding:16px 18px;color:#ffffff;font-weight:800;letter-spacing:0.18em;">AUXEL</div>`}
            <div style="font-size:12px;font-weight:700;letter-spacing:0.22em;text-transform:uppercase;color:#1873d4;">${escapeHtml(eyebrow)}</div>
            <div style="margin-top:10px;font-size:28px;line-height:1.2;font-weight:800;color:#0f172a;">${escapeHtml(title)}</div>
            <div style="margin:14px auto 0 auto;max-width:520px;font-size:16px;line-height:1.7;color:#475569;">${escapeHtml(intro)}</div>
          </td>
        </tr>
        <tr>
          <td style="padding:0;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;background:#ffffff;border:1px solid #dbe7f3;border-radius:28px;overflow:hidden;box-shadow:0 18px 45px rgba(15,23,42,0.08);">
              <tr>
                <td style="padding:32px 32px 20px 32px;">
                  ${bodyHtml}
                </td>
              </tr>
              <tr>
                <td style="padding:0 32px 32px 32px;">
                  <div style="border-top:1px solid #e2e8f0;padding-top:20px;font-size:13px;line-height:1.7;color:#64748b;">
                    ${supportHtml}
                  </div>
                </td>
              </tr>
            </table>
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>`;
}

function htmlLinkFragment(resetUrl: string): string {
  return renderEmailShell({
    eyebrow: "Password reset",
    title: "Reset your caregiver password",
    intro:
      "Use the secure link below to choose a new password for your AuXel caregiver account.",
    sourceUrl: resetUrl,
    bodyHtml: `
      <p style="margin:0 0 16px 0;">Someone requested a password reset for your AuXel account.</p>
      <p style="margin:0 0 24px 0;">If this was you, continue with the secure button below. The link expires in <strong>1 hour</strong>.</p>
      <p style="margin:0 0 24px 0;">
        <a href="${escapeHtml(resetUrl)}" style="display:inline-block;border-radius:18px;background:#1873d4;padding:14px 22px;color:#ffffff;text-decoration:none;font-weight:700;">Reset password</a>
      </p>
      <div style="border-radius:20px;background:#f8fafc;border:1px solid #e2e8f0;padding:16px 18px;">
        <div style="font-weight:700;color:#0f172a;margin-bottom:6px;">Didn’t request this?</div>
        <div style="font-size:14px;color:#475569;line-height:1.6;">You can ignore this email and your current password will stay active.</div>
      </div>`,
    supportHtml:
      "If the button does not open, copy and paste the link into your browser. If anything about this reset seems unexpected, secure your email account first and request a fresh reset from the AuXel app.",
  });
}

function htmlOtpFragment(code: string, minutes: number, continueUrl: string): string {
  const safeCode = escapeHtml(code);
  return renderEmailShell({
    eyebrow: "Verification code",
    title: "Use this code to reset your password",
    intro:
      "Enter the verification code below on the AuXel password recovery page to continue safely.",
    sourceUrl: continueUrl,
    bodyHtml: `
      <p style="margin:0 0 16px 0;">Your password reset verification code is:</p>
      <div style="margin:0 0 20px 0;border-radius:24px;background:linear-gradient(135deg,#eff6ff,#f8fafc);border:1px solid #cfe1f4;padding:20px;text-align:center;">
        <div style="font-size:32px;font-weight:800;letter-spacing:0.28em;font-variant-numeric:tabular-nums;color:#0f172a;">${safeCode}</div>
      </div>
      <div style="border-radius:20px;background:#f8fafc;border:1px solid #e2e8f0;padding:16px 18px;margin-bottom:20px;">
        <div style="font-weight:700;color:#0f172a;margin-bottom:6px;">Keep in mind</div>
        <div style="font-size:14px;color:#475569;line-height:1.7;">This code expires in <strong>${minutes} minutes</strong>. If you don’t see the AuXel page right away, check spam or promotions before requesting another code.</div>
      </div>
      <p style="margin:0 0 24px 0;">
        <a href="${escapeHtml(continueUrl)}" style="display:inline-block;border-radius:18px;background:#1873d4;padding:14px 22px;color:#ffffff;text-decoration:none;font-weight:700;">Open password reset</a>
      </p>
      <p style="margin:0;color:#475569;">If you didn’t request this reset, you can ignore this email and your password will stay the same.</p>`,
    supportHtml:
      "This recovery flow is intended for the caregiver account owner. Voice preferences, child profiles, and consent settings are not changed by a password reset. If you suspect unauthorized access, secure your email account and start a fresh reset request.",
  });
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function sendViaSmtp(
  to: string,
  from: string,
  subject: string,
  html: string,
  text: string,
): Promise<PasswordResetMailResult> {
  const smtpUrl = process.env.SMTP_URL?.trim();
  let transporter: Transporter;

  if (smtpUrl) {
    transporter = nodemailer.createTransport(smtpUrl);
  } else {
    const host = process.env.SMTP_HOST?.trim();
    if (!host) {
      return {
        ok: false,
        provider: "none",
        failureReason: "not_configured",
        accepted: [],
        rejected: [],
        providerMessageId: null,
        providerLastEvent: null,
        detail: "SMTP is not configured.",
      };
    }
    const port = Number(process.env.SMTP_PORT ?? "587");
    const secure =
      process.env.SMTP_SECURE === "true" ||
      process.env.SMTP_SECURE === "1" ||
      port === 465;
    const user = process.env.SMTP_USER?.trim();
    transporter = nodemailer.createTransport({
      host,
      port,
      secure,
      // B4-T: production never sends credentials or reset links unencrypted; STARTTLS is mandatory, not opportunistic.
      requireTLS: !secure && isProductionEnv(process.env),
      auth: user ? { user, pass: process.env.SMTP_PASS ?? "" } : undefined,
    });
  }

  try {
    const info = await transporter.sendMail({
      from,
      to,
      subject,
      html,
      text,
      encoding: "utf-8",
    });
    // nodemailer 10 types these as optional (one result type for every transport). SMTP always sets both; without
    // them the outcome is unknown, so it is reported as a failed send (the catch below), never as delivered.
    if (!info.accepted || !info.rejected) throw new Error("SMTP send returned no recipient result");
    const accepted = info.accepted.map(String);
    const rejected = info.rejected.map(String);
    if (rejected.length > 0) {
      return {
        ok: false,
        provider: "smtp",
        failureReason: "provider_rejected",
        accepted,
        rejected,
        providerMessageId: info.messageId ?? null,
        providerLastEvent: null,
        detail: typeof info.response === "string" ? info.response : null,
      };
    }
    return {
      ok: true,
      provider: "smtp",
      accepted,
      rejected,
      providerMessageId: info.messageId ?? null,
      providerLastEvent: null,
      detail: typeof info.response === "string" ? info.response : null,
    };
  } catch (e) {
    const detail = e instanceof Error ? e.message : String(e);
    logger.error({ detail: withoutEmailAddresses(detail) }, "[password reset] SMTP error");
    return {
      ok: false,
      provider: "smtp",
      failureReason: "request_failed",
      accepted: [],
      rejected: [],
      providerMessageId: null,
      providerLastEvent: null,
      detail,
    };
  }
}

async function retrieveResendLastEvent(apiKey: string, emailId: string): Promise<string | null> {
  try {
    const res = await fetch(`https://api.resend.com/emails/${emailId}`, {
      method: "GET",
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    if (!res.ok) return null;
    const body = (await res.json().catch(() => null)) as { last_event?: unknown } | null;
    return typeof body?.last_event === "string" ? body.last_event : null;
  } catch {
    return null;
  }
}

async function sendViaResend(
  to: string,
  from: string,
  subject: string,
  html: string,
  text: string,
): Promise<PasswordResetMailResult> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) {
    return {
      ok: false,
      provider: "none",
      failureReason: "not_configured",
      accepted: [],
      rejected: [],
      providerMessageId: null,
      providerLastEvent: null,
      detail: "Resend is not configured.",
    };
  }

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json; charset=utf-8",
      },
      body: JSON.stringify({
        from,
        to: [to],
        subject,
        html,
        text,
      }),
    });

    if (!res.ok) {
      const t = await res.text().catch(() => "");
      logger.error({ status: res.status, body: withoutEmailAddresses(t) }, "[password reset] Resend error");
      return {
        ok: false,
        provider: "resend",
        failureReason: "provider_rejected",
        accepted: [],
        rejected: [to],
        providerMessageId: null,
        providerLastEvent: null,
        detail: `${res.status} ${t}`.trim(),
      };
    }

    const body = (await res.json().catch(() => null)) as { id?: unknown } | null;
    const providerMessageId = typeof body?.id === "string" ? body.id : null;
    const providerLastEvent =
      providerMessageId != null ? await retrieveResendLastEvent(apiKey, providerMessageId) : null;

    return {
      ok: true,
      provider: "resend",
      accepted: [to],
      rejected: [],
      providerMessageId,
      providerLastEvent,
      detail: null,
    };
  } catch (e) {
    const detail = e instanceof Error ? e.message : String(e);
    logger.error({ detail: withoutEmailAddresses(detail) }, "[password reset] Resend request failed");
    return {
      ok: false,
      provider: "resend",
      failureReason: "request_failed",
      accepted: [],
      rejected: [],
      providerMessageId: null,
      providerLastEvent: null,
      detail,
    };
  }
}

async function deliver(
  to: string,
  from: string,
  subject: string,
  htmlInner: string,
  text: string,
  mailgun: { tags: string[]; purpose: string } = { tags: ["password_reset"], purpose: "password_reset" },
): Promise<PasswordResetMailResult> {
  const html = wrapUtf8EmailHtml(htmlInner);

  if (isMailgunConfigured()) {
    const result = await sendMailgunMessage({
      from,
      to,
      subject,
      html,
      text,
      tags: mailgun.tags,
      variables: { purpose: mailgun.purpose },
    });
    return result.ok
      ? {
          ok: true,
          provider: "mailgun",
          accepted: result.accepted,
          rejected: result.rejected,
          providerMessageId: result.providerMessageId,
          providerLastEvent: result.providerLastEvent,
          detail: result.detail,
        }
      : {
          ok: false,
          provider: "mailgun",
          failureReason: result.failureReason,
          accepted: result.accepted,
          rejected: result.rejected,
          providerMessageId: result.providerMessageId,
          providerLastEvent: result.providerLastEvent,
          detail: result.detail,
        };
  }

  const smtpConfigured = Boolean(process.env.SMTP_URL?.trim() || process.env.SMTP_HOST?.trim());
  if (smtpConfigured) {
    return sendViaSmtp(to, from, subject, html, text);
  }

  if (process.env.RESEND_API_KEY?.trim()) {
    return sendViaResend(to, from, subject, html, text);
  }

  logger.warn(
    "[password reset] No mail transport. Set SMTP_URL or SMTP_HOST (+ optional credentials), or RESEND_API_KEY — plus EMAIL_FROM.",
  );
  return {
    ok: false,
    provider: "none",
    failureReason: "not_configured",
    accepted: [],
    rejected: [],
    providerMessageId: null,
    providerLastEvent: null,
    detail: "No mail transport is configured.",
  };
}

function requireFrom(): string | null {
  const from = process.env.EMAIL_FROM?.trim();
  if (!from) {
    logger.warn(
      "[password reset] EMAIL_FROM is not set. Set EMAIL_FROM and either SMTP or RESEND_API_KEY.",
    );
    return null;
  }
  return from;
}

/**
 * Any transactional email (crisis alerts, therapist invites) through the same transport choice as password reset:
 * Mailgun, then SMTP, then Resend. Before this, crisis and invite emails went only through Mailgun, so a deployment
 * with SMTP sent password codes but never a crisis alert (Workstream B, E2E-007).
 */
export async function sendTransactionalEmail(args: {
  to: string;
  subject: string;
  htmlInner: string;
  text: string;
  purpose: string;
  tags: string[];
}): Promise<PasswordResetMailResult> {
  const from = process.env.EMAIL_FROM?.trim();
  if (!from) {
    return {
      ok: false,
      provider: "none",
      failureReason: "missing_from",
      accepted: [],
      rejected: [],
      providerMessageId: null,
      providerLastEvent: null,
      detail: "EMAIL_FROM is not configured.",
    };
  }
  return deliver(args.to, from, args.subject, args.htmlInner, args.text, { tags: args.tags, purpose: args.purpose });
}

/** Legacy magic-link email (still available for ops / future use). */
export async function sendPasswordResetEmail(to: string, resetUrl: string): Promise<PasswordResetMailResult> {
  const from = requireFrom();
  if (!from) {
    return {
      ok: false,
      provider: "none",
      failureReason: "missing_from",
      accepted: [],
      rejected: [],
      providerMessageId: null,
      providerLastEvent: null,
      detail: "EMAIL_FROM is not configured.",
    };
  }
  const text = `Reset your password: ${resetUrl}\n\nExpires in 1 hour.`;
  return deliver(to, from, SUBJECT_LINK, htmlLinkFragment(resetUrl), text);
}

/**
 * @param continueUrlAbsolute — full https URL to open forgot-password (with ?email=) from the email client
 */
export async function sendPasswordResetOtpEmail(
  to: string,
  code: string,
  continueUrlAbsolute: string,
): Promise<PasswordResetMailResult> {
  const from = requireFrom();
  if (!from) {
    return {
      ok: false,
      provider: "none",
      failureReason: "missing_from",
      accepted: [],
      rejected: [],
      providerMessageId: null,
      providerLastEvent: null,
      detail: "EMAIL_FROM is not configured.",
    };
  }
  const mins = PASSWORD_RESET_OTP_MINUTES;
  const text = `Your AuXel verification code is ${code}. It expires in ${mins} minute(s).\n\nContinue on the website: ${continueUrlAbsolute}\n\nIf you didn’t request this, ignore this email.`;
  return deliver(
    to,
    from,
    SUBJECT_OTP,
    htmlOtpFragment(code, mins, continueUrlAbsolute),
    text,
  );
}
