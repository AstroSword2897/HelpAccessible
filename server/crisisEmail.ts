import { sendTransactionalEmail } from "./passwordResetEmail";
import type { CrisisSeverity, CrisisTriggerType } from "@shared/schema";
import { CRISIS_EMERGENCY_LINE, crisisEventDescription, crisisEventTitle } from "@shared/behavior/crisisCopy";

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

import { getAppUrl } from "./appUrl";

export async function sendTherapistInviteEmail(args: {
  to: string;
  childName: string;
  caregiverName: string;
  inviteUrl: string;
  expiresAt: Date;
}): Promise<{ ok: boolean; detail?: string }> {
  const expires = args.expiresAt.toLocaleString();
  const result = await sendTransactionalEmail({
    to: args.to,
    subject: `AuXel: ${args.caregiverName} invited you to view ${args.childName}'s progress`,
    text: `You have been invited to view clinical summaries for ${args.childName} on AuXel.\n\nAccept: ${args.inviteUrl}\n\nExpires: ${expires}\n\nThis link is single-use.`,
    htmlInner: `<p>You have been invited to view clinical summaries for <strong>${escapeHtml(args.childName)}</strong> on AuXel.</p><p><a href="${escapeHtml(args.inviteUrl)}">Accept invitation</a></p><p>Expires: ${escapeHtml(expires)}</p>`,
    purpose: "therapist_invite",
    tags: ["therapist-invite"],
  });

  return { ok: result.ok, detail: result.ok ? undefined : result.detail ?? undefined };
}

export async function sendCrisisAlertEmail(args: {
  to: string;
  childName: string;
  triggerType: CrisisTriggerType;
  severity: CrisisSeverity;
  triggerPayload: Record<string, unknown>;
  /** 2.5: the one reminder for an alert nobody has acknowledged yet. */
  reminder?: boolean;
}): Promise<{ ok: boolean; failure?: string }> {
  const title = crisisEventTitle(args.triggerType, args.severity);
  const description = crisisEventDescription(args.triggerType, args.triggerPayload);
  const dashboardUrl = `${getAppUrl()}/dashboard`;
  const lead = args.reminder ? "Reminder: nobody has opened this alert yet. " : "";

  // The description can carry a caregiver's SOS note and the child's name: escaped, never HTML.
  const result = await sendTransactionalEmail({
    to: args.to,
    subject: `${args.reminder ? "Reminder: " : ""}AuXel alert (${args.severity}): ${title} — ${args.childName}`,
    text: `${lead}${title}\n\n${description}\n\n${CRISIS_EMERGENCY_LINE}\n\nOpen dashboard: ${dashboardUrl}`,
    purpose: "crisis_alert",
    htmlInner: `<p>${escapeHtml(lead)}<strong>${escapeHtml(title)}</strong> (${args.severity})</p><p>${escapeHtml(description)}</p><p><strong>${escapeHtml(CRISIS_EMERGENCY_LINE)}</strong></p><p><a href="${dashboardUrl}">Open dashboard</a></p>`,
    tags: ["crisis-alert", args.triggerType, ...(args.reminder ? ["crisis-reminder"] : [])],
  });

  return result.ok ? { ok: true } : { ok: false, failure: describeEmailFailure(result) };
}

const MAX_FAILURE_CHARS = 300;

/**
 * MAIL-1: why a send failed, for the delivery record: "<provider> <reason>: <detail>". Addresses are masked (the
 * record must not copy the recipient) and the text is bounded.
 */
export function describeEmailFailure(result: { provider: string; failureReason: string; detail: string | null }): string {
  const text = `${result.provider} ${result.failureReason}${result.detail ? `: ${result.detail}` : ""}`;
  return text.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+/g, "<email>").slice(0, MAX_FAILURE_CHARS);
}
