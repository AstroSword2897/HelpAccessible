import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@shared/routes";
import type { ChildProfileResponse } from "@shared/routes";

export function useVoiceSampleDelete(childId?: number | null) {
  const qc = useQueryClient();

  return useMutation({
    mutationFn: async () => {
      const qs =
        childId != null
          ? `?${new URLSearchParams({ childId: String(childId) }).toString()}`
          : "";
      const res = await fetch(`${api.communicationVoice.remove.path}${qs}`, {
        method: api.communicationVoice.remove.method,
        credentials: "include",
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { message?: string };
        throw new Error(body.message ?? `Delete failed (${res.status})`);
      }
      return (await res.json()) as ChildProfileResponse;
    },
    onSuccess: (data) => {
      qc.setQueryData(["childProfile", childId ?? null], data);
    },
  });
}
