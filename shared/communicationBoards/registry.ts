import { AAC_BOARD_CATALOG, DEFAULT_ENABLED_BOARD_IDS } from "./catalog";
import type { AacBoard, AacFrequencyTier, AacHotspot, CommunicationTapPayload } from "./types";
import { communicationTapPayloadSchema } from "./types";

const boardById = new Map(AAC_BOARD_CATALOG.map((b) => [b.id, b]));

export function getAacBoard(boardId: string): AacBoard | undefined {
  return boardById.get(boardId);
}

export function getAacHotspot(boardId: string, tileId: string, page?: number): AacHotspot | undefined {
  const board = getAacBoard(boardId);
  if (!board) return undefined;
  return board.hotspots.find((h) => h.tileId === tileId && (page == null || h.page === page));
}

export function resolveHotspotSpeak(boardId: string, tileId: string, page?: number): string | undefined {
  return getAacHotspot(boardId, tileId, page)?.speak;
}

export function isSafetyHotspot(boardId: string, tileId: string, page?: number): boolean {
  const h = getAacHotspot(boardId, tileId, page);
  return h?.kind === "safety" && h.routeTo === "crisis";
}

export function boardsByFrequencyTier(
  enabledIds: readonly string[] = DEFAULT_ENABLED_BOARD_IDS,
): Record<AacFrequencyTier, AacBoard[]> {
  const enabled = new Set(enabledIds);
  const result: Record<AacFrequencyTier, AacBoard[]> = {
    daily: [],
    sometimes: [],
    rare: [],
  };
  for (const board of AAC_BOARD_CATALOG) {
    if (!enabled.has(board.id)) continue;
    result[board.frequencyTier].push(board);
  }
  return result;
}

export function validateCommunicationTapPayload(
  payload: unknown,
  opts?: { requireBoardTile?: boolean },
): { ok: true; data: CommunicationTapPayload } | { ok: false; message: string } {
  const parsed = communicationTapPayloadSchema.safeParse(payload);
  if (!parsed.success) {
    return { ok: false, message: parsed.error.errors[0]?.message ?? "Invalid communication tap payload" };
  }

  const data = parsed.data;
  if (!opts?.requireBoardTile) {
    if (data.intent && !data.boardId) return { ok: true, data };
  }

  if (!data.boardId || !data.tileId) {
    return { ok: false, message: "boardId and tileId required for board taps" };
  }

  const hotspot = getAacHotspot(data.boardId, data.tileId, data.page);
  if (!hotspot && data.boardId !== "core") {
    return { ok: false, message: `Unknown tile ${data.boardId}/${data.tileId}` };
  }

  if (hotspot && hotspot.speak !== data.text) {
    return { ok: false, message: "Tile text does not match registry" };
  }

  if (hotspot && hotspot.kind !== data.kind) {
    return { ok: false, message: "Tile kind does not match registry" };
  }

  return { ok: true, data };
}

export function normalizeEnabledBoardIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [...DEFAULT_ENABLED_BOARD_IDS];
  const valid = raw.filter((id): id is string => typeof id === "string" && boardById.has(id));
  return valid.length > 0 ? valid : [...DEFAULT_ENABLED_BOARD_IDS];
}

export function normalizeActiveBoardId(raw: unknown, enabled: string[]): string {
  if (typeof raw === "string" && enabled.includes(raw)) return raw;
  return enabled[0] ?? DEFAULT_ENABLED_BOARD_IDS[0] ?? "daily-activities";
}
