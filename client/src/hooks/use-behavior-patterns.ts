import { useQuery } from "@tanstack/react-query";
import { api } from "@shared/routes";
import { apiFetch } from "@/lib/apiFetch";

export function useBehaviorPatterns(childId?: number | null, windowDays = 28) {
  const cid = childId ?? null;
  return useQuery({
    queryKey: ["behaviorPatterns", cid, windowDays],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (cid != null) params.set("childId", String(cid));
      if (windowDays !== 28) params.set("windowDays", String(windowDays));
      const qs = params.toString() ? `?${params.toString()}` : "";
      const data = await apiFetch<unknown>(`${api.behaviorEvents.patterns.path}${qs}`, { on401: "redirect" });
      return api.behaviorEvents.patterns.responses[200].parse(data);
    },
    staleTime: 30 * 1000,
    retry: 1,
    enabled: cid != null,
  });
}
