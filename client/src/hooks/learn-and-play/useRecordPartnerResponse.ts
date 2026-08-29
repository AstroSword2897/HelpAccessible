import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@shared/routes";
import { apiFetch } from "@/lib/apiFetch";

export function useRecordPartnerResponse(childId: number | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      functionalSupportEventId: string;
      actionId: string;
      recordedBy?: "caregiver" | "teacher" | "clinician";
    }) => {
      return apiFetch(api.playComm.partnerResponseEvent.path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          eventType: "partner_response_recorded",
          functionalSupportEventId: input.functionalSupportEventId,
          actionId: input.actionId,
          recordedBy: input.recordedBy ?? "caregiver",
          timestamp: new Date().toISOString(),
        }),
        on401: "throw",
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["playCommFunctionalSupportEvents", childId] });
    },
  });
}
