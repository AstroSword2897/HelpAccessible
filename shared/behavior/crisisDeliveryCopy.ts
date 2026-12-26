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
  else if (summary.email === "not_sent") parts.push("Email: not sent");
  else if (summary.email === "failed") parts.push("Email: could not send (will retry)");
  // 2.5: retries have stopped; saying "will retry" here would promise a message that is never sent.
  else if (summary.email === "failed_permanent") parts.push("Email: could not be sent. Check the email address in settings");
  return parts.join(" · ");
}
