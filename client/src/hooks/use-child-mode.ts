import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@shared/routes";
import { apiFetch } from "@/lib/apiFetch";

const CHILD_MODE_QUERY_KEY = ["childMode"] as const;

export function useChildModeStatus() {
  return useQuery({
    queryKey: CHILD_MODE_QUERY_KEY,
    queryFn: async () => {
      const res = await fetch(api.childMode.status.path, { credentials: "include" });
      if (res.status === 401) return null;
      if (!res.ok) throw new Error(`Request failed: ${res.status}`);
      const data = await res.json();
      return api.childMode.status.responses[200].parse(data);
    },
    staleTime: 15 * 1000,
    retry: false,
  });
}

export function useEnterChildMode() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (childId: number) => {
      const validated = api.childMode.enter.input.parse({ childId });
      const data = await apiFetch<unknown>(api.childMode.enter.path, {
        method: api.childMode.enter.method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(validated),
        on401: "throw",
      });
      return api.childMode.enter.responses[200].parse(data);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: CHILD_MODE_QUERY_KEY });
    },
  });
}

export function useExitChildMode() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (pin?: string) => {
      const validated = api.childMode.exit.input.parse({ pin });
      const data = await apiFetch<unknown>(api.childMode.exit.path, {
        method: api.childMode.exit.method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(validated),
        on401: "throw",
      });
      return api.childMode.exit.responses[200].parse(data);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: CHILD_MODE_QUERY_KEY });
    },
  });
}
