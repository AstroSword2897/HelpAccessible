import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  api,
  type AdaptiveApplyEventInput,
  type AdaptiveReadModelResponse,
} from "@shared/routes";
import { apiFetch } from "@/lib/apiFetch";

function adaptiveStateKey(childId: number | null | undefined) {
  return ["adaptiveState", childId] as const;
}

function adaptiveHistoryKey(childId: number | null | undefined, limit: number, offset: number) {
  return ["adaptiveHistory", childId, limit, offset] as const;
}

export function useAdaptiveState(childId: number | null | undefined) {
  return useQuery({
    queryKey: adaptiveStateKey(childId),
    enabled: childId != null,
    queryFn: async () => {
      const qs = new URLSearchParams({ childId: String(childId) }).toString();
      const data = await apiFetch<unknown>(`${api.adaptive.getState.path}?${qs}`, { on401: "redirect" });
      return api.adaptive.getState.responses[200].parse(data);
    },
    staleTime: 15_000,
  });
}

/**
 * What the tablet may read: the derived UI contract, plus the assessed support level that is its baseline
 * (a locked tablet can't read the assessment itself; docs/ADAPTIVE_UI_NOTES.md, 2026-10-28).
 */
export function useAdaptiveUiContract(childId: number | null | undefined) {
  const query = useAdaptiveState(childId);
  return {
    ...query,
    data: query.data?.uiContract ?? null,
    assessmentSupportLevel: query.data?.assessmentSupportLevel ?? null,
  };
}

export function useAdaptiveHistory(
  childId: number | null | undefined,
  options?: { limit?: number; offset?: number },
) {
  const limit = options?.limit ?? 50;
  const offset = options?.offset ?? 0;
  return useQuery({
    queryKey: adaptiveHistoryKey(childId, limit, offset),
    enabled: childId != null,
    queryFn: async () => {
      const qs = new URLSearchParams({
        childId: String(childId),
        limit: String(limit),
        offset: String(offset),
      }).toString();
      const data = await apiFetch<unknown>(`${api.adaptive.listHistory.path}?${qs}`, { on401: "redirect" });
      return api.adaptive.listHistory.responses[200].parse(data);
    },
    staleTime: 15_000,
  });
}

export function useApplyAdaptiveEvent(childId: number | null | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: Omit<AdaptiveApplyEventInput, "childId"> & { childId?: number }): Promise<AdaptiveReadModelResponse> => {
      const payload = api.adaptive.applyEvent.input.parse({
        ...input,
        childId: input.childId ?? childId,
      });
      const res = await fetch(api.adaptive.applyEvent.path, {
        method: api.adaptive.applyEvent.method,
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(
          typeof body === "object" && body && "message" in body && typeof body.message === "string"
            ? body.message
            : "Failed to apply adaptive event",
        );
      }
      return api.adaptive.applyEvent.responses[201].parse(await res.json());
    },
    onSuccess: (result) => {
      queryClient.setQueryData(adaptiveStateKey(childId), result);
      queryClient.invalidateQueries({ queryKey: adaptiveHistoryKey(childId, 50, 0) });
    },
  });
}
