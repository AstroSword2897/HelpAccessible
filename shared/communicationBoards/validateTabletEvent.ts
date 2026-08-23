import { getAacBoard, getAacHotspot } from "./registry";
import { communicationTapPayloadSchema } from "./types";

const SPELLED_MESSAGE_TILE_ID = "spelled-message";

export type TabletEventIngestRow = {
  eventType: string;
  payload: Record<string, unknown>;
};

export function validateTabletEventPayload(event: TabletEventIngestRow): { ok: true } | { ok: false; message: string } {
  if (event.eventType !== "communication_tap") return { ok: true };

  const intent = event.payload.intent;
  if (typeof intent === "string" && ["need", "distress", "refusal", "help"].includes(intent)) {
    if (!event.payload.boardId) return { ok: true };
  }

  const parsed = communicationTapPayloadSchema.safeParse(event.payload);
  if (!parsed.success) {
    return { ok: false, message: parsed.error.errors[0]?.message ?? "Invalid communication_tap payload" };
  }

  const { boardId, tileId, page, text, kind } = parsed.data;
  if (!boardId || !tileId) {
    return { ok: false, message: "communication_tap requires boardId and tileId for board packs" };
  }

  if (boardId === "core") return { ok: true };

  if (tileId === SPELLED_MESSAGE_TILE_ID) {
    const board = getAacBoard(boardId);
    if (board?.layout === "spell" && kind === "phrase" && text.trim().length > 0) {
      return { ok: true };
    }
    return { ok: false, message: `Unknown board tile: ${boardId}/${tileId}` };
  }

  const hotspot = getAacHotspot(boardId, tileId, page);
  if (!hotspot) {
    return { ok: false, message: `Unknown board tile: ${boardId}/${tileId}` };
  }
  if (hotspot.speak !== text) {
    return { ok: false, message: "Tile speak text does not match registry" };
  }
  if (hotspot.kind !== kind) {
    return { ok: false, message: "Tile kind does not match registry" };
  }

  return { ok: true };
}
