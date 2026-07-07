import type { z } from "zod";
import type { crisisDeliverySummarySchema } from "./phase4Schemas";

export type CrisisDeliverySummary = z.infer<typeof crisisDeliverySummarySchema>;

/** One-line status for crisis banner footer. */
export function crisisDeliveryStatusLine(summary?: CrisisDeliverySummary): string | null {
  if (!summary) return null;
  const parts: string[] = [];
  if (summary.inApp === "delivered") parts.push("In-app: seen");
  else parts.push("In-app: pending");
  if (summary.email === "not_configured") parts.push("Email: not set up");
  else if (summary.email === "delivered") parts.push("Email: sent");
  else if (summary.email === "pending") parts.push("Email: sending…");
  else if (summary.email === "failed" || summary.email === "failed_permanent")
    parts.push("Email: could not send (will retry)");
  return parts.join(" · ");
}

/** Toast copy after POST /api/crisis/sos based on duplicate flag and delivery summary. */
export function crisisSosToastCopy(data: {
  isDuplicate?: boolean;
  deliverySummary?: CrisisDeliverySummary;
}): { title: string; description: string } {
  if (data.isDuplicate) {
    return { title: "SOS already active", description: "An open alert is already on record for this child." };
  }
  const email = data.deliverySummary?.email;
  if (email === "failed" || email === "failed_permanent") {
    return {
      title: "SOS recorded",
      description: "Email could not be sent (will retry). Your alert is saved in the app.",
    };
  }
  if (email === "not_configured") {
    return {
      title: "SOS recorded",
      description: "Alert saved in the app. Add an email in settings for team notifications.",
    };
  }
  return {
    title: "SOS recorded",
    description: "Notifying your team — check the banner for status.",
  };
}
