import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@shared/routes";
import { apiFetch } from "@/lib/apiFetch";

export function useBehaviorEvents(childId?: number | null) {
  const cid = childId ?? null;
  return useQuery({
    queryKey: ["behaviorEvents", cid],
    queryFn: async () => {
      const qs = cid != null ? `?${new URLSearchParams({ childId: String(cid) }).toString()}` : "";
      const data = await apiFetch<unknown>(`${api.behaviorEvents.list.path}${qs}`, { on401: "redirect" });
      return api.behaviorEvents.list.responses[200].parse(data);
    },
    staleTime: 10 * 1000,
    retry: 1,
    enabled: cid != null,
  });
}

export function useCreateBehaviorEvent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: unknown) => {
      const validated = api.behaviorEvents.create.input.parse(body);
      const res = await fetch(api.behaviorEvents.create.path, {
        method: api.behaviorEvents.create.method,
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(validated),
      });
      if (!res.ok) {
        const msg = ((await res.json().catch(() => ({}))) as any)?.message ?? res.statusText ?? "Request failed";
        throw new Error(msg);
      }
      return api.behaviorEvents.create.responses[201].parse(await res.json());
    },
    onSuccess: (_row, vars: any) => {
      qc.invalidateQueries({ queryKey: ["behaviorEvents", vars?.childId ?? null] });
      qc.invalidateQueries({ queryKey: ["behaviorEvents"] });
      qc.invalidateQueries({ queryKey: ["behaviorPatterns", vars?.childId ?? null] });
      qc.invalidateQueries({ queryKey: ["behaviorPatterns"] });
      qc.invalidateQueries({ queryKey: ["behaviorRecommendations", vars?.childId ?? null] });
      qc.invalidateQueries({ queryKey: ["behaviorRecommendations"] });
    },
  });
}

