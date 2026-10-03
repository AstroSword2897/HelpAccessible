import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@shared/routes";
import { apiFetch } from "@/lib/apiFetch";
import type { LapThemeId } from "@shared/learn-and-play";

function queryKey(childId: number | null) {
  return ["learnAndPlayWorldState", childId] as const;
}

export function useWorldState(childId: number | null) {
  return useQuery({
    queryKey: queryKey(childId),
    enabled: childId != null,
    queryFn: async () => {
      const res = await fetch(`${api.learnAndPlayWorldState.get.path}?childId=${childId}`, {
        credentials: "include",
      });
      if (res.status === 401 || res.status === 403 || res.status === 404) return null;
      if (!res.ok) throw new Error(`Request failed: ${res.status}`);
      const data = await res.json();
      return api.learnAndPlayWorldState.get.responses[200].parse(data);
    },
    staleTime: 15 * 1000,
    retry: false,
  });
}

export function useVisitLocation(childId: number | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (locationId: LapThemeId | null) => {
      if (childId == null) throw new Error("No child selected");
      const validated = api.learnAndPlayWorldState.visit.input.parse({ childId, locationId });
      const data = await apiFetch<unknown>(api.learnAndPlayWorldState.visit.path, {
        method: api.learnAndPlayWorldState.visit.method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(validated),
        on401: "redirect",
      });
      return api.learnAndPlayWorldState.visit.responses[200].parse(data);
    },
    onSuccess: (data) => {
      queryClient.setQueryData(queryKey(childId), data);
    },
  });
}
