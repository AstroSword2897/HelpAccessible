/**
 * PIN-1 (docs/backlog/PIN-1-forgot-pin-email-reset.md): the "Forgot your PIN?" email.
 * Intended function: carry a one-time code that lets the caregiver choose a new tablet PIN. The PIN itself is a
 * one-way hash and is never in this email. No child name either: the email only needs to reach the account owner.
 * Sent through the shared transport (Mailgun, then SMTP, then Resend) like every other transactional email.
 */
import {
  getPasswordResetMailServiceStatus,
  sendTransactionalEmail,
  type PasswordResetMailResult,
} from "./passwordResetEmail";
import { PARENTAL_PIN_RESET_CODE_MINUTES } from "@shared/parentalControls";

export const PARENTAL_PIN_RESET_EMAIL_SUBJECT = "Your AuXel caregiver PIN reset code";

export function getParentalPinResetMailStatus() {
  return getPasswordResetMailServiceStatus();
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function parentalPinResetEmailText(code: string): string {
  return [
    "Someone entered the wrong caregiver PIN on your AuXel tablet three times and asked to reset it.",
    "",
    `Your reset code is: ${code}`,
    "",
    `It expires in ${PARENTAL_PIN_RESET_CODE_MINUTES} minutes and works once. Enter it on the tablet, then choose a new PIN.`,
    "",
    "If this wasn't you, ignore this email. Your PIN stays the same.",
  ].join("\n");
}

export function parentalPinResetEmailHtml(code: string): string {
  const safeCode = escapeHtml(code);
  return `
    <p>Someone entered the wrong caregiver PIN on your AuXel tablet three times and asked to reset it.</p>
    <p>Your reset code is:</p>
    <p style="font-size:32px;font-weight:800;letter-spacing:0.28em;font-variant-numeric:tabular-nums;">${safeCode}</p>
    <p>It expires in <strong>${PARENTAL_PIN_RESET_CODE_MINUTES} minutes</strong> and works once. Enter it on the tablet,
    then choose a new PIN.</p>
    <p>If this wasn't you, ignore this email. Your PIN stays the same.</p>`;
}

export async function sendParentalPinResetEmail(to: string, code: string): Promise<PasswordResetMailResult> {
  return sendTransactionalEmail({
    to,
    subject: PARENTAL_PIN_RESET_EMAIL_SUBJECT,
    text: parentalPinResetEmailText(code),
    htmlInner: parentalPinResetEmailHtml(code),
    purpose: "parental_pin_reset",
    tags: ["parental-pin-reset"],
  });
}
