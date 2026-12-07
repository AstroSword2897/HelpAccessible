import { useMutation, useQuery } from "@tanstack/react-query";
import { api } from "@shared/routes";
import { apiFetch } from "@/lib/apiFetch";

export function useBehaviorRecommendations(childId?: number | null, windowDays = 28) {
  const cid = childId ?? null;
  return useQuery({
    queryKey: ["behaviorRecommendations", cid, windowDays],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (cid != null) params.set("childId", String(cid));
      if (windowDays !== 28) params.set("windowDays", String(windowDays));
      const qs = params.toString() ? `?${params.toString()}` : "";
      const data = await apiFetch<unknown>(`${api.behaviorRecommendations.get.path}${qs}`, { on401: "redirect" });
      return api.behaviorRecommendations.get.responses[200].parse(data);
    },
    staleTime: 30 * 1000,
    retry: 1,
    enabled: cid != null,
  });
}

export function useDismissBehaviorRecommendation() {
  return useMutation({
    mutationFn: async (input: { childId: number; interventionId: string }) => {
      const body = api.behaviorRecommendations.dismiss.input.parse(input);
      const data = await apiFetch<unknown>(api.behaviorRecommendations.dismiss.path, {
        method: api.behaviorRecommendations.dismiss.method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        on401: "redirect",
      });
      return api.behaviorRecommendations.dismiss.responses[200].parse(data);
    },
  });
}
