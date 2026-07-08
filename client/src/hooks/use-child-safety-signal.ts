import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { ChildSafetySignalBody } from "@shared/communicationBoards";

export function useChildSafetySignal() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: ChildSafetySignalBody) => {
      const res = await fetch("/api/crisis/child-signal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const json = (await res.json().catch(() => ({}))) as { error?: { message?: string }; message?: string };
        throw new Error(json.error?.message ?? json.message ?? "Safety signal failed");
      }
      return res.json() as Promise<{ message: string; isDuplicate?: boolean }>;
    },
    onSuccess: (_data, vars) => {
      qc.invalidateQueries({ queryKey: ["crisisEvents", vars.childId ?? null] });
    },
  });
}
