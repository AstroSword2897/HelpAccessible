import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api, type SessionLogInput } from "@shared/routes";
import { apiFetch } from "@/lib/apiFetch";

export function useSessionLogs(options?: {
  childId?: number | null;
  limit?: number;
  offset?: number;
  since?: Date | string;
  eventType?: string;
}) {
  const childId = options?.childId ?? null;
  const limit = options?.limit ?? 50;
  const offset = options?.offset ?? 0;
  const since = options?.since ? new Date(options.since).toISOString() : null;
  const eventType = options?.eventType ?? null;

  return useQuery({
    queryKey: ["sessionLogs", childId, limit, offset, since, eventType],
    queryFn: async () => {
      const qs = new URLSearchParams({
        ...(childId != null ? { childId: String(childId) } : {}),
        limit: String(limit),
        offset: String(offset),
        ...(since ? { since } : {}),
        ...(eventType ? { eventType } : {}),
      }).toString();
      const data = await apiFetch<unknown>(`${api.sessionLogs.list.path}?${qs}`, { on401: "redirect" });
      return api.sessionLogs.list.responses[200].parse(data);
    },
    staleTime: 30 * 1000,
    retry: 2,
  });
}

/** Full-window daily counts (SQL GROUP BY) — not truncated by list page size. */
export function useSessionLogDailyCounts(options?: {
  childId?: number | null;
  days?: number;
  eventType?: string;
}) {
  const childId = options?.childId ?? null;
  const days = options?.days ?? 7;
  const eventType = options?.eventType ?? null;

  return useQuery({
    queryKey: ["sessionLogDailyCounts", childId, days, eventType],
    queryFn: async () => {
      const qs = new URLSearchParams({
        ...(childId != null ? { childId: String(childId) } : {}),
        days: String(days),
        ...(eventType ? { eventType } : {}),
      }).toString();
      const data = await apiFetch<unknown>(`${api.sessionLogs.dailyCounts.path}?${qs}`, {
        on401: "redirect",
      });
      return api.sessionLogs.dailyCounts.responses[200].parse(data);
    },
    enabled: childId != null,
    staleTime: 30 * 1000,
    retry: 2,
  });
}

export function useCreateSessionLog() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (data: SessionLogInput) => {
      // Coerce numeric inputs just in case they come from HTML forms as strings
      const coercedData = {
        ...data,
        childId: Number(data.childId),
        responseTimeMs: data.responseTimeMs ? Number(data.responseTimeMs) : undefined,
      };

      const validated = api.sessionLogs.create.input.parse(coercedData);

      const res = await fetch(api.sessionLogs.create.path, {
        method: api.sessionLogs.create.method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(validated),
        credentials: "include",
      });

      if (!res.ok) {
        if (res.status === 400) {
          const error = api.sessionLogs.create.responses[400].parse(await res.json());
          throw new Error(error.message);
        }
        throw new Error("Failed to create session log");
      }
      return api.sessionLogs.create.responses[201].parse(await res.json());
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["sessionLogs"] });
      queryClient.invalidateQueries({ queryKey: ["sessionLogDailyCounts"] });
    },
  });
}
