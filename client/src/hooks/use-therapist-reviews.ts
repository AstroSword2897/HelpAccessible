/**
 * Package 5: the therapist review channel. Caregiver side: list, ask, decide. Therapist side: list, review.
 * None of these touch the care plan or settings, so they refresh only the review lists.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { therapistReviewListSchema, therapistReviewSchema } from "@shared/behavior/therapistReviewContract";
import type { CaregiverReviewDecision, TherapistReviewFinding } from "@shared/behavior/therapistReviewContract";
import { apiFetch } from "@/lib/apiFetch";

async function postJson(path: string, body: unknown) {
  const res = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const json = (await res.json().catch(() => ({}))) as { message?: string; error?: { message?: string } };
    throw new Error(json.error?.message ?? json.message ?? res.statusText ?? "Request failed");
  }
  return therapistReviewSchema.parse(await res.json());
}

export function useCaregiverReviews(childId?: number | null) {
  const cid = childId ?? null;
  return useQuery({
    queryKey: ["caregiverReviews", cid],
    queryFn: async () => therapistReviewListSchema.parse(await apiFetch<unknown>(`/api/behavior/reviews?childId=${cid}`, { on401: "redirect" })),
    staleTime: 30 * 1000,
    retry: 1,
    enabled: cid != null,
  });
}

export function useRequestReview() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { childId: number; interventionId?: string; carePlanItemId?: number }) => postJson("/api/behavior/reviews/requests", body),
    onSettled: (_d, _e, vars) => qc.invalidateQueries({ queryKey: ["caregiverReviews", vars.childId] }),
  });
}

export function useDecideReview(childId: number | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, decision }: { id: number; decision: CaregiverReviewDecision }) => postJson(`/api/behavior/reviews/${id}/decision`, { decision }),
    onSettled: () => qc.invalidateQueries({ queryKey: ["caregiverReviews", childId] }),
  });
}

export function useTherapistReviews(childId?: number | null) {
  const cid = childId ?? null;
  return useQuery({
    queryKey: ["therapistReviews", cid],
    queryFn: async () =>
      therapistReviewListSchema.parse(await apiFetch<unknown>(`/api/therapist/children/${cid}/reviews`, { on401: "redirect" })),
    staleTime: 30 * 1000,
    retry: 1,
    enabled: cid != null,
  });
}

export type TherapistReviewInput = {
  requestId?: number;
  interventionId?: string;
  carePlanItemId?: number;
  finding: TherapistReviewFinding;
  note?: string;
};

export function useSubmitTherapistReview(childId: number | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: TherapistReviewInput) => postJson(`/api/therapist/children/${childId}/reviews`, body),
    // Settled, not success: after a 409 ("already answered") the list must stop showing the request as open.
    onSettled: () => qc.invalidateQueries({ queryKey: ["therapistReviews", childId] }),
  });
}
