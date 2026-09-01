import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type LearnerProfileInput, type LearnerProfileResponse } from "@shared/routes";
import { apiFetch } from "@/lib/apiFetch";

function learnerProfileKey(childId?: number | null) {
  return ["learnerProfile", childId ?? null] as const;
}

export function useLearnerProfile(childId?: number | null) {
  return useQuery({
    queryKey: learnerProfileKey(childId),
    enabled: childId != null,
    queryFn: async () => {
      const qs = new URLSearchParams({ childId: String(childId) }).toString();
      const data = await apiFetch<unknown>(`${api.learnerProfile.get.path}?${qs}`, { on401: "redirect" });
      const parsed = api.learnerProfile.get.responses[200].parse(data);
      return parsed as LearnerProfileResponse | null;
    },
    staleTime: 30_000,
  });
}

export function useUpsertLearnerProfile() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: LearnerProfileInput & { childId?: number }) => {
      const validated = api.learnerProfile.upsert.input.parse(input);
      const data = await apiFetch<unknown>(api.learnerProfile.upsert.path, {
        method: api.learnerProfile.upsert.method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(validated),
        on401: "redirect",
      });
      return api.learnerProfile.upsert.responses[200].parse(data);
    },
    onSuccess: (_data, vars) => {
      const childId = vars.childId ?? null;
      queryClient.invalidateQueries({ queryKey: learnerProfileKey(childId) });
      queryClient.invalidateQueries({ queryKey: ["behaviorJourney", childId] });
      queryClient.invalidateQueries({ queryKey: ["behaviorRecommendations", childId] });
      queryClient.invalidateQueries({ queryKey: ["adaptiveState", childId] });
    },
  });
}
