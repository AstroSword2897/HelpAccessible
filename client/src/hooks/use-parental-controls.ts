import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@shared/routes";
import { apiFetch, ApiError } from "@/lib/apiFetch";
import type { PinVerifyOutcome } from "./use-pin-entry";

export type VerifyPinResult = PinVerifyOutcome;

const PARENTAL_CONTROLS_QUERY_KEY = ["parentalControls"] as const;

export function useParentalControls() {
  return useQuery({
    queryKey: PARENTAL_CONTROLS_QUERY_KEY,
    queryFn: async () => {
      const res = await fetch(api.parentalControls.get.path, { credentials: "include" });
      if (res.status === 401 || res.status === 403) return null;
      if (!res.ok) throw new Error(`Request failed: ${res.status}`);
      const data = await res.json();
      return api.parentalControls.get.responses[200].parse(data);
    },
    staleTime: 60 * 1000,
    retry: false,
  });
}

export function useSetParentalPin() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (pin: string) => {
      const validated = api.parentalControls.setPin.input.parse({ pin });
      try {
        const data = await apiFetch<unknown>(api.parentalControls.setPin.path, {
          method: api.parentalControls.setPin.method,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(validated),
          on401: "redirect",
        });
        return api.parentalControls.setPin.responses[200].parse(data);
      } catch (e) {
        if (e instanceof ApiError && e.status === 400) throw new Error(e.message || "Invalid PIN");
        throw e instanceof Error ? e : new Error("Failed to set PIN");
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: PARENTAL_CONTROLS_QUERY_KEY });
    },
  });
}

export function useUpdateParentalControlsSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (pinLockEnabled: boolean) => {
      const validated = api.parentalControls.updateSettings.input.parse({ pinLockEnabled });
      try {
        const data = await apiFetch<unknown>(api.parentalControls.updateSettings.path, {
          method: api.parentalControls.updateSettings.method,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(validated),
          on401: "redirect",
        });
        return api.parentalControls.updateSettings.responses[200].parse(data);
      } catch (e) {
        if (e instanceof ApiError && e.status === 400) throw new Error(e.message || "Could not update setting");
        throw e instanceof Error ? e : new Error("Failed to update setting");
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: PARENTAL_CONTROLS_QUERY_KEY });
    },
  });
}

/** Never throws on 401/423 — those are expected outcomes the caller renders inline, not errors. */
export function useVerifyParentalPin() {
  return useMutation({
    mutationFn: async (pin: string): Promise<PinVerifyOutcome> => {
      const res = await fetch(api.parentalControls.verifyPin.path, {
        method: api.parentalControls.verifyPin.method,
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin }),
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok) return { ok: true };
      // A wrong PIN is 401 {ok:false, remainingAttempts}; a bare 401 means the session ended,
      // which must not be shown as "Incorrect PIN. 0 attempts left."
      if (res.status === 401 && body.ok === false) {
        return { ok: false, kind: "invalid", remainingAttempts: body.remainingAttempts ?? 0 };
      }
      if (res.status === 401) {
        return { ok: false, kind: "error", message: "Your session has ended. Sign in again to continue." };
      }
      if (res.status === 423) return { ok: false, kind: "locked", lockedUntil: body.lockedUntil };
      return { ok: false, kind: "error", message: body.message ?? "Could not verify PIN." };
    },
  });
}
