import {
  messageHasChildConfirmedSegment,
  type MessageSegment,
} from "@shared/learn-and-play/play-comm";
import { api } from "@shared/routes";

export type SendPlayCommResult = "sent" | "needs_confirmation" | "failed";

export const PLAY_COMM_DEVICE_ID = "web" as const;

/**
 * Persist a draft then send. Clears only happen in the caller after `"sent"`.
 * A 409 with no child-confirmed segment is `"needs_confirmation"` — draft stays.
 */
export async function sendPlayCommMessage(args: {
  childId: number;
  sessionId: string;
  segments: MessageSegment[];
  deviceId?: string;
  outputMode?: "visual" | "speech_output" | "both" | "none";
}): Promise<SendPlayCommResult> {
  if (!messageHasChildConfirmedSegment(args.segments)) {
    return "needs_confirmation";
  }
  const draftRes = await fetch(api.playComm.draft.path, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      childId: args.childId,
      sessionId: args.sessionId,
      deviceId: args.deviceId ?? PLAY_COMM_DEVICE_ID,
      segments: args.segments,
      outputMode: args.outputMode ?? "both",
    }),
  });
  if (!draftRes.ok) return "failed";
  const draft = (await draftRes.json()) as { id?: string };
  if (!draft.id) return "failed";
  const sendPath = api.playComm.send.path.replace(":id", draft.id);
  const sendRes = await fetch(sendPath, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  if (sendRes.status === 409) return "needs_confirmation";
  if (!sendRes.ok) return "failed";
  return "sent";
}
