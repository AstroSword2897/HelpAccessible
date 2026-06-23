import { useQuery } from "@tanstack/react-query";
import { api, type VoiceAnalyticsSummaryResponse } from "@shared/routes";
import { apiFetch } from "@/lib/apiFetch";

export function useVoiceAnalyticsSummary(childId?: number | null) {
  return useQuery({
    queryKey: ["voiceAnalyticsSummary", childId ?? null],
    queryFn: async () => {
      const qs =
        childId != null
          ? `?${new URLSearchParams({ childId: String(childId) }).toString()}`
          : "";
      const data = await apiFetch<unknown>(`${api.voiceAnalytics.summary.path}${qs}`, { on401: "redirect" });
      return api.voiceAnalytics.summary.responses[200].parse(data);
    },
    enabled: childId != null,
    staleTime: 30 * 1000,
    retry: 2,
  });
}

export function useVoiceAnalyticsEvents(options?: { childId?: number | null; limit?: number; offset?: number }) {
  const childId = options?.childId ?? null;
  const limit = options?.limit ?? 25;
  const offset = options?.offset ?? 0;

  return useQuery({
    queryKey: ["voiceAnalyticsEvents", childId, limit, offset],
    queryFn: async () => {
      const qs = new URLSearchParams({
        ...(childId != null ? { childId: String(childId) } : {}),
        limit: String(limit),
        offset: String(offset),
      }).toString();
      const data = await apiFetch<unknown>(`${api.voiceAnalytics.list.path}?${qs}`, { on401: "redirect" });
      return api.voiceAnalytics.list.responses[200].parse(data);
    },
    enabled: childId != null,
    staleTime: 30 * 1000,
    retry: 2,
  });
}

export type { VoiceAnalyticsSummaryResponse };
