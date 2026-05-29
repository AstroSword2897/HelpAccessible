import { isMailgunConfigured, sendMailgunMessage } from "./mailgun";
import type { CrisisSeverity, CrisisTriggerType } from "@shared/schema";
import { crisisEventDescription, crisisEventTitle } from "@shared/behavior/crisisCopy";

function appUrl(): string {
  return (process.env.PUBLIC_APP_URL ?? process.env.APP_URL ?? "http://localhost:5000").replace(
    /\/$/,
    "",
  );
}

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
    html: `<p>You have been invited to view clinical summaries for <strong>${args.childName}</strong> on AuXel.</p><p><a href="${args.inviteUrl}">Accept invitation</a></p><p>Expires: ${expires}</p>`,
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
}): Promise<{ ok: boolean }> {
  const from = process.env.EMAIL_FROM?.trim();
  if (!from || !isMailgunConfigured()) return { ok: false };

  const title = crisisEventTitle(args.triggerType, args.severity);
  const description = crisisEventDescription(args.triggerType, args.triggerPayload);
  const dashboardUrl = `${appUrl()}/dashboard`;

  const result = await sendMailgunMessage({
    from,
    to: args.to,
    subject: `AuXel alert (${args.severity}): ${title} — ${args.childName}`,
    text: `${title}\n\n${description}\n\nOpen dashboard: ${dashboardUrl}`,
    html: `<p><strong>${title}</strong> (${args.severity})</p><p>${description}</p><p><a href="${dashboardUrl}">Open dashboard</a></p>`,
    tags: ["crisis-alert", args.triggerType],
  });

  return { ok: result.ok };
}
