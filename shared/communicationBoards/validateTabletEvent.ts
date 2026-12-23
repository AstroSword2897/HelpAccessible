import { getAacBoard, getAacHotspot } from "./registry";
import { isTypedTileBoard, isTypedTileId, normalizeTileWords, tileWordsProblem } from "./typedTiles";
import { communicationTapPayloadSchema } from "./types";

const SPELLED_MESSAGE_TILE_ID = "spelled-message";
/** The pain-scale board's composed message ("My stomach hurts, a lot"): a pain report, like a distress tile. */
export const PAIN_MESSAGE_TILE_ID = "pain-composed";
const PAIN_SCALE_BOARD_ID = "pain-scale";

/** A distress report must name a real distress tile or the pain-scale message, so an ordinary tile can't be one. */
function validateDistressReport(payload: Record<string, unknown>): { ok: true } | { ok: false; message: string } {
  const { boardId, tileId } = payload;
  if (typeof boardId !== "string" || typeof tileId !== "string") {
    return { ok: false, message: "distress_reported requires boardId and tileId" };
  }
  if (tileId === PAIN_MESSAGE_TILE_ID) {
    return boardId === PAIN_SCALE_BOARD_ID ? { ok: true } : { ok: false, message: "A pain message comes only from the pain scale" };
  }
  const hotspot = getAacHotspot(boardId, tileId);
  if (hotspot?.adaptiveSignal !== "distress") {
    return { ok: false, message: `Not a distress tile: ${boardId}/${tileId}` };
  }
  return { ok: true };
}

export type TabletEventIngestRow = {
  eventType: string;
  payload: Record<string, unknown>;
};

export function validateTabletEventPayload(event: TabletEventIngestRow): { ok: true } | { ok: false; message: string } {
  if (event.eventType === "distress_reported") return validateDistressReport(event.payload);
  if (event.eventType !== "communication_tap") return { ok: true };

  const intent = event.payload.intent;
  if (typeof intent === "string" && ["need", "distress", "refusal", "help"].includes(intent)) {
    if (!event.payload.boardId) return { ok: true };
  }

  const parsed = communicationTapPayloadSchema.safeParse(event.payload);
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0]?.message ?? "Invalid communication_tap payload" };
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

  // V1-15: a typed tile's words aren't in the catalog (like a spelled message), so the tap is checked against the
  // typed-tile rules instead: an ordinary phrase on a board drawn as tiles, never a safety tile.
  if (isTypedTileId(tileId)) {
    const wordsOk = text === normalizeTileWords(text) && tileWordsProblem(text) === null;
    return kind === "phrase" && isTypedTileBoard(boardId) && wordsOk
      ? { ok: true }
      : { ok: false, message: `Unknown board tile: ${boardId}/${tileId}` };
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
