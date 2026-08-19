import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@shared/routes";
import { apiFetch } from "@/lib/apiFetch";
import {
  instructionalDecisionRowSchema,
  instructionalReviewQueueRowSchema,
  type InstructionalDecisionRow,
  type InstructionalReviewQueueRow,
} from "@shared/instructional-safety/instructionalDecisions";
import type { InstructionalCandidate } from "@shared/instructional-safety/candidate";
import { instructionalSafetyDecisionSchema } from "@shared/instructional-safety/decision";

export function useInstructionalDecisions(childId: number | null | undefined, limit = 20) {
  return useQuery({
    queryKey: ["instructionalDecisions", childId, limit],
    enabled: childId != null,
    queryFn: async () => {
      const qs = new URLSearchParams({ childId: String(childId), limit: String(limit) }).toString();
      const data = await apiFetch<unknown>(`${api.instructional.decisions.path}?${qs}`, { on401: "redirect" });
      return instructionalDecisionRowSchema.array().parse(
        Array.isArray(data)
          ? data.map((row) => {
              const record = row as Record<string, unknown>;
              return {
                ...record,
                createdAt:
                  record.createdAt instanceof Date
                    ? record.createdAt.toISOString()
                    : record.createdAt,
              };
            })
          : [],
      ) as InstructionalDecisionRow[];
    },
    staleTime: 15_000,
  });
}

export function useInstructionalReviewQueue(childId: number | null | undefined) {
  return useQuery({
    queryKey: ["instructionalReviewQueue", childId],
    enabled: childId != null,
    queryFn: async () => {
      const qs = new URLSearchParams({ childId: String(childId) }).toString();
      const data = await apiFetch<unknown>(`${api.instructional.reviewQueue.path}?${qs}`, { on401: "redirect" });
      return instructionalReviewQueueRowSchema.array().parse(Array.isArray(data) ? data : []) as InstructionalReviewQueueRow[];
    },
    staleTime: 15_000,
  });
}

export function useDecideInstructionalReview(childId: number | null | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: { id: number; status: "approved" | "edited" | "declined" | "contact_professional"; note?: string }) => {
      const res = await fetch(api.instructional.decideReview.path.replace(":id", String(input.id)), {
        method: api.instructional.decideReview.method,
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ status: input.status, note: input.note }),
      });
      if (!res.ok) {
        throw new Error("Unable to update review item");
      }
      return instructionalReviewQueueRowSchema.parse(await res.json());
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["instructionalReviewQueue", childId] });
      queryClient.invalidateQueries({ queryKey: ["instructionalDecisions", childId] });
    },
  });
}

export function useCommitInstructionalCandidate(childId: number | null | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: { candidate: InstructionalCandidate; outcome?: "offered" | "declined" }) => {
      const res = await fetch("/api/instructional/candidates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ childId, ...input }),
      });
      if (!res.ok) {
        throw new Error("Unable to log instructional candidate");
      }
      return instructionalSafetyDecisionSchema.parse(await res.json());
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["instructionalDecisions", childId] });
    },
  });
}
