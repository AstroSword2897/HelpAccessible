import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@shared/routes";
import { apiFetch } from "@/lib/apiFetch";

function queryKey(childId: number | null) {
  return ["playtimeSettings", childId] as const;
}

export function usePlaytimeSettings(childId: number | null) {
  return useQuery({
    queryKey: queryKey(childId),
    enabled: childId != null,
    queryFn: async () => {
      const res = await fetch(`${api.playtimeSettings.get.path}?childId=${childId}`, {
        credentials: "include",
      });
      if (res.status === 401 || res.status === 403 || res.status === 404) return null;
      if (!res.ok) throw new Error(`Request failed: ${res.status}`);
      const data = await res.json();
      return api.playtimeSettings.get.responses[200].parse(data);
    },
    staleTime: 30 * 1000,
    retry: false,
  });
}

export function useUpdatePlaytimeSettings(childId: number | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (
      update: Omit<import("zod").infer<typeof api.playtimeSettings.update.input>, "childId">,
    ) => {
      if (childId == null) throw new Error("No child selected");
      const validated = api.playtimeSettings.update.input.parse({ ...update, childId });
      const data = await apiFetch<unknown>(api.playtimeSettings.update.path, {
        method: api.playtimeSettings.update.method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(validated),
        on401: "redirect",
      });
      return api.playtimeSettings.update.responses[200].parse(data);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKey(childId) });
    },
  });
}

/**
 * The tablet's minimal view of caregiver Playtime settings (AU-PLAY-02). In child mode the server
 * serves the pinned child whatever childId is sent. null on 401/403/404.
 */
export function usePlaytimeChildView(childId: number | null) {
  return useQuery({
    queryKey: ["playtimeChildView", childId] as const,
    enabled: childId != null,
    queryFn: async () => {
      const res = await fetch(`${api.playtimeSettings.childView.path}?childId=${childId}`, {
        credentials: "include",
      });
      if (res.status === 401 || res.status === 403 || res.status === 404) return null;
      if (!res.ok) throw new Error(`Request failed: ${res.status}`);
      return api.playtimeSettings.childView.responses[200].parse(await res.json());
    },
    staleTime: 30 * 1000,
    retry: false,
  });
}
