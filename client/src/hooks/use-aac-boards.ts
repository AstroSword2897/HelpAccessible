import { useQuery } from "@tanstack/react-query";
import { AAC_BOARD_CATALOG, getAacBoard, type AacBoard } from "@shared/communicationBoards";
import { AAC_CATALOG_VERSION, type AacBoardsResponse } from "@shared/aac-service";
import { apiFetch } from "@/lib/apiFetch";
import { aacBoardsPath, isAacViaService } from "@/lib/aac/viaService";

function localFallback(): AacBoardsResponse {
  return {
    catalogVersion: AAC_CATALOG_VERSION,
    boards: AAC_BOARD_CATALOG.map((board) => ({
      ...board,
      tilesDeterministic: board.hotspots,
      tilesRanked: board.hotspots,
      rankingApplied: false,
      fallbackReason: "local_catalog",
    })),
  };
}

export function useAacBoards(childId: number | null) {
  return useQuery({
    queryKey: ["aacBoards", childId],
    queryFn: async (): Promise<AacBoardsResponse> => {
      if (!isAacViaService() || childId == null) return localFallback();
      try {
        return await apiFetch<AacBoardsResponse>(aacBoardsPath(childId));
      } catch {
        return localFallback();
      }
    },
    enabled: childId != null,
    staleTime: 60_000,
  });
}

export function resolveActiveBoard(boardId: string, remote?: AacBoardsResponse | null): AacBoard | undefined {
  const local = getAacBoard(boardId);
  const ranked = remote?.boards.find((b) => b.id === boardId);
  if (!local) return undefined;
  if (!ranked) return local;
  return { ...local, hotspots: ranked.tilesRanked };
}
