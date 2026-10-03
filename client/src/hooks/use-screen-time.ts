import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api, type ScreenTimeStatusResponse } from "@shared/routes";

function screenTimeQueryKey(childId?: number | null) {
  return ["screenTimeStatus", childId ?? null] as const;
}

export function useScreenTimeStatus(childId: number | null | undefined, enabled: boolean) {
  return useQuery({
    queryKey: screenTimeQueryKey(childId),
    queryFn: async () => {
      const qs = new URLSearchParams({ childId: String(childId) }).toString();
      const res = await fetch(`${api.parentalControls.usageStatus.path}?${qs}`, { credentials: "include" });
      if (!res.ok) throw new Error(`Request failed: ${res.status}`);
      const data = await res.json();
      return api.parentalControls.usageStatus.responses[200].parse(data);
    },
    enabled: enabled && childId != null,
    staleTime: 0,
    retry: false,
  });
}

/** Sends a whole-minute usage delta (normally 1, once per minute) and returns the fresh lock status. */
export function useScreenTimeTick() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: { childId: number; deltaMinutes: number }): Promise<ScreenTimeStatusResponse> => {
      const validated = api.parentalControls.usageTick.input.parse(input);
      const res = await fetch(api.parentalControls.usageTick.path, {
        method: api.parentalControls.usageTick.method,
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(validated),
      });
      if (!res.ok) throw new Error(`Request failed: ${res.status}`);
      const data = await res.json();
      return api.parentalControls.usageTick.responses[200].parse(data);
    },
    onSuccess: (data, variables) => {
      queryClient.setQueryData(screenTimeQueryKey(variables.childId), data);
    },
  });
}

// Discriminated on `kind` (see use-pin-entry.ts) to avoid a catch-all `status: number` branch
// structurally overlapping the 401/423 literal branches and breaking narrowing.
export type GrantExtraTimeResult =
  | { ok: true; status: ScreenTimeStatusResponse }
  | { ok: false; kind: "invalid"; remainingAttempts: number }
  | { ok: false; kind: "locked"; lockedUntil: string }
  | { ok: false; kind: "error"; message: string };

/** Re-verifies the PIN inline (no short-lived unlock token to carry between requests). */
export function useGrantExtraScreenTime() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: { childId: number; pin: string }): Promise<GrantExtraTimeResult> => {
      const res = await fetch(api.parentalControls.grantExtra.path, {
        method: api.parentalControls.grantExtra.method,
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok) {
        queryClient.setQueryData(screenTimeQueryKey(input.childId), body);
        return { ok: true, status: body as ScreenTimeStatusResponse };
      }
      // Wrong PIN is 401 {ok:false, remainingAttempts}; a bare 401 means the session ended.
      if (res.status === 401 && body.ok === false) {
        return { ok: false, kind: "invalid", remainingAttempts: body.remainingAttempts ?? 0 };
      }
      if (res.status === 401) {
        return { ok: false, kind: "error", message: "Your session has ended. Sign in again to continue." };
      }
      if (res.status === 423) {
        return { ok: false, kind: "locked", lockedUntil: body.lockedUntil };
      }
      return { ok: false, kind: "error", message: body.message ?? "Could not grant extra time." };
    },
  });
}
