import { isMailgunConfigured, sendMailgunMessage } from "./mailgun";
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
  const from = process.env.EMAIL_FROM?.trim();
  if (!from || !isMailgunConfigured()) {
    return { ok: false, detail: "Email not configured" };
  }

  const expires = args.expiresAt.toLocaleString();
  const result = await sendMailgunMessage({
    from,
    to: args.to,
    subject: `AuXel: ${args.caregiverName} invited you to view ${args.childName}'s progress`,
    text: `You have been invited to view clinical summaries for ${args.childName} on AuXel.\n\nAccept: ${args.inviteUrl}\n\nExpires: ${expires}\n\nThis link is single-use.`,
    html: `<p>You have been invited to view clinical summaries for <strong>${escapeHtml(args.childName)}</strong> on AuXel.</p><p><a href="${escapeHtml(args.inviteUrl)}">Accept invitation</a></p><p>Expires: ${escapeHtml(expires)}</p>`,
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
}): Promise<{ ok: boolean }> {
  const from = process.env.EMAIL_FROM?.trim();
  if (!from || !isMailgunConfigured()) return { ok: false };

  const title = crisisEventTitle(args.triggerType, args.severity);
  const description = crisisEventDescription(args.triggerType, args.triggerPayload);
  const dashboardUrl = `${getAppUrl()}/dashboard`;
  const lead = args.reminder ? "Reminder: nobody has opened this alert yet. " : "";

  // The description can carry a caregiver's SOS note and the child's name: escaped, never HTML.
  const result = await sendMailgunMessage({
    from,
    to: args.to,
    subject: `${args.reminder ? "Reminder: " : ""}AuXel alert (${args.severity}): ${title} — ${args.childName}`,
    text: `${lead}${title}\n\n${description}\n\n${CRISIS_EMERGENCY_LINE}\n\nOpen dashboard: ${dashboardUrl}`,
    html: `<p>${escapeHtml(lead)}<strong>${escapeHtml(title)}</strong> (${args.severity})</p><p>${escapeHtml(description)}</p><p><strong>${escapeHtml(CRISIS_EMERGENCY_LINE)}</strong></p><p><a href="${dashboardUrl}">Open dashboard</a></p>`,
    tags: ["crisis-alert", args.triggerType, ...(args.reminder ? ["crisis-reminder"] : [])],
  });

  return { ok: result.ok };
}
