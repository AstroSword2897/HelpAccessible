import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@shared/routes";
import type { ChildProfileResponse } from "@shared/routes";

export function useVoiceSampleUpload(childId?: number | null) {
  const qc = useQueryClient();

  return useMutation({
    mutationFn: async (payload: { audioBase64: string; mimeType: "audio/webm" | "audio/mp4" | "audio/wav" | "audio/ogg" }) => {
      const res = await fetch(api.communicationVoice.upload.path, {
        method: api.communicationVoice.upload.method,
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ ...payload, childId: childId ?? undefined }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { message?: string };
        throw new Error(body.message ?? `Upload failed (${res.status})`);
      }
      return (await res.json()) as ChildProfileResponse;
    },
    onSuccess: (data) => {
      qc.setQueryData(["childProfile", childId ?? null], data);
    },
  });
}
