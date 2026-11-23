/**
 * Consolidation package 4: the care plan and caregiver outcome reports for the "This week" section on Overview.
 * A report is not a completion, so it refreshes only the report list (never recommendations or outcomes).
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@shared/routes";
import type { OutcomeReportBody } from "@shared/behavior/outcomeReportSchemas";
import { apiFetch } from "@/lib/apiFetch";

export function useCarePlanItems(childId?: number | null) {
  const cid = childId ?? null;
  return useQuery({
    queryKey: ["carePlanItems", cid],
    queryFn: async () => {
      const qs = cid != null ? `?${new URLSearchParams({ childId: String(cid) }).toString()}` : "";
      const data = await apiFetch<unknown>(`${api.carePlanItems.list.path}${qs}`, { on401: "redirect" });
      return api.carePlanItems.list.responses[200].parse(data);
    },
    staleTime: 30 * 1000,
    retry: 1,
    enabled: cid != null,
  });
}

export function useOutcomeReports(childId?: number | null) {
  const cid = childId ?? null;
  return useQuery({
    queryKey: ["outcomeReports", cid],
    queryFn: async () => {
      const data = await apiFetch<unknown>(`${api.behaviorOutcomeReports.list.path}?childId=${cid}`, { on401: "redirect" });
      return api.behaviorOutcomeReports.list.responses[200].parse(data);
    },
    staleTime: 30 * 1000,
    retry: 1,
    enabled: cid != null,
  });
}

export function useReportOutcome() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: OutcomeReportBody) => {
      const validated = api.behaviorOutcomeReports.create.input.parse(body);
      const res = await fetch(api.behaviorOutcomeReports.create.path, {
        method: api.behaviorOutcomeReports.create.method,
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(validated),
      });
      if (!res.ok) {
        const json = (await res.json().catch(() => ({}))) as { message?: string; error?: { message?: string } };
        throw new Error(json.error?.message ?? json.message ?? res.statusText ?? "Request failed");
      }
      return api.behaviorOutcomeReports.create.responses[201].parse(await res.json());
    },
    onSuccess: (_data, vars) => {
      qc.invalidateQueries({ queryKey: ["outcomeReports", vars.childId] });
    },
  });
}
