import { repairActionUsedEventSchema } from "@shared/learn-and-play/play-comm";
import { api } from "@shared/routes";

export async function postRepairEvent(args: {
  actionId: string;
  childId: string;
  sessionId: string;
  priorMessageId?: string;
  newSegmentId?: string;
}): Promise<void> {
  const body = repairActionUsedEventSchema.parse({
    eventType: "repair_action_used",
    actionId: args.actionId,
    childId: args.childId,
    sessionId: args.sessionId,
    priorMessageId: args.priorMessageId,
    newSegmentId: args.newSegmentId,
    timestamp: new Date().toISOString(),
  });
  await fetch(api.playComm.repairEvent.path, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}
