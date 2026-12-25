import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@shared/routes";
import { apiFetch } from "@/lib/apiFetch";
import type { InterventionId } from "@shared/behavior/interventionCatalog";

/** Server code when the ideas a parent saw are no longer the current recommendations (BLM-D-01). */
export const RECOMMENDATIONS_CHANGED = "RECOMMENDATIONS_CHANGED";

export class RecommendationsChangedError extends Error {
  constructor() {
    super("Your suggestions were updated. Please review them and try again.");
    this.name = "RecommendationsChangedError";
  }
}

export function useBehaviorOutcomes(childId?: number | null, windowDays = 28) {
  const cid = childId ?? null;
  return useQuery({
    queryKey: ["behaviorOutcomes", cid, windowDays],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (cid != null) params.set("childId", String(cid));
      if (windowDays !== 28) params.set("windowDays", String(windowDays));
      const qs = params.toString() ? `?${params.toString()}` : "";
      const data = await apiFetch<unknown>(`${api.behaviorOutcomes.get.path}${qs}`, { on401: "redirect" });
      return api.behaviorOutcomes.get.responses[200].parse(data);
    },
    staleTime: 30 * 1000,
    retry: 1,
    enabled: cid != null,
  });
}

export function useApplyCarePlanRecommendations() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: {
      childId?: number;
      interventionIds?: InterventionId[];
      recommendationRanks?: number[];
      idempotencyKey?: string;
    }) => {
      const idempotencyKey = body.idempotencyKey ?? crypto.randomUUID();
      const validated = api.carePlanApplyRecommendations.input.parse({ ...body, idempotencyKey });
      const res = await fetch(api.carePlanApplyRecommendations.path, {
        method: api.carePlanApplyRecommendations.method,
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(validated),
      });
      if (!res.ok) {
        const json = (await res.json().catch(() => ({}))) as { message?: string; error?: { message?: string } };
        if (res.status === 409 && json.message === RECOMMENDATIONS_CHANGED) {
          throw new RecommendationsChangedError();
        }
        throw new Error(json.error?.message ?? json.message ?? res.statusText ?? "Request failed");
      }
      return api.carePlanApplyRecommendations.responses[200].parse(await res.json());
    },
    onSuccess: (_data, vars) => {
      const cid = vars.childId ?? null;
      qc.invalidateQueries({ queryKey: ["behaviorRecommendations", cid] });
      qc.invalidateQueries({ queryKey: ["behaviorOutcomes", cid] });
      qc.invalidateQueries({ queryKey: ["carePlanItems", cid] });
    },
    onError: (err, vars) => {
      if (err instanceof RecommendationsChangedError) {
        qc.invalidateQueries({ queryKey: ["behaviorRecommendations", vars.childId ?? null] });
      }
    },
  });
}

export function useCompleteIntervention() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: {
      childId?: number;
      interventionId: string;
      /** Package 4: the plan item this Done is for, when the idea is in the plan. */
      carePlanItemId?: number;
      notes?: string;
    }) => {
      const validated = api.behaviorInterventionComplete.input.parse(body);
      const res = await fetch(api.behaviorInterventionComplete.path, {
        method: api.behaviorInterventionComplete.method,
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(validated),
      });
      if (!res.ok) {
        const json = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
        throw new Error(json.error?.message ?? res.statusText ?? "Request failed");
      }
      return api.behaviorInterventionComplete.responses[200].parse(await res.json());
    },
    onSuccess: (_data, vars) => {
      const cid = vars.childId ?? null;
      qc.invalidateQueries({ queryKey: ["behaviorRecommendations", cid] });
      qc.invalidateQueries({ queryKey: ["behaviorOutcomes", cid] });
      // GUIDE-1: Done on a plan item takes it out of the plan.
      qc.invalidateQueries({ queryKey: ["carePlanItems", cid] });
    },
  });
}
