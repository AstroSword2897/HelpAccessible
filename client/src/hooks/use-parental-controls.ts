import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@shared/routes";
import { apiFetch, ApiError } from "@/lib/apiFetch";
import type { PinVerifyOutcome } from "./use-pin-entry";
import { forgetPinResetCode, rememberPinResetCode } from "@/lib/pinResetCodeRecord";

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

export type RequestPinResetCodeResult =
  | { ok: true; sentTo: string; expiresInMinutes: number }
  | { ok: false; message: string };

/** PIN-1: email a one-time code to the account address. Never throws; the panel shows the message inline. */
export function useRequestPinResetCode() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (): Promise<RequestPinResetCodeResult> => {
      try {
        const res = await fetch(api.parentalControls.forgotPin.path, {
          method: api.parentalControls.forgotPin.method,
          credentials: "include",
        });
        const body = await res.json().catch(() => ({}));
        if (res.ok) {
          const parsed = api.parentalControls.forgotPin.responses[200].parse(body);
          return { ok: true, sentTo: parsed.sentTo, expiresInMinutes: parsed.expiresInMinutes };
        }
        return { ok: false, message: body.message ?? "The code couldn't be sent. Try again." };
      } catch {
        return { ok: false, message: "The code couldn't be sent. Check the connection and try again." };
      }
    },
    onSuccess: (result) => {
      if (result.ok) rememberPinResetCode(queryClient, result.sentTo, result.expiresInMinutes);
    },
  });
}

export type ResetPinWithCodeResult =
  | { ok: true }
  | { ok: false; kind: "wrong_code"; remainingAttempts: number }
  | { ok: false; kind: "expired" | "error"; message: string };

/** PIN-1: use the emailed code to set a new PIN. Never throws; outcomes are shown inline. */
export function useResetPinWithCode() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: { code: string; pin: string }): Promise<ResetPinWithCodeResult> => {
      try {
        const res = await fetch(api.parentalControls.resetPinWithCode.path, {
          method: api.parentalControls.resetPinWithCode.method,
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(input),
        });
        const body = await res.json().catch(() => ({}));
        if (res.ok) return { ok: true };
        if (res.status === 401 && body.ok === false) {
          return { ok: false, kind: "wrong_code", remainingAttempts: body.remainingAttempts ?? 0 };
        }
        if (res.status === 401) {
          return { ok: false, kind: "error", message: "Your session has ended. Sign in again to continue." };
        }
        if (body.code === "reset_code_expired" || body.code === "reset_code_attempts_exhausted") {
          return { ok: false, kind: "expired", message: body.message ?? "Ask for a new code." };
        }
        return { ok: false, kind: "error", message: body.message ?? "The PIN couldn't be changed. Try again." };
      } catch {
        return { ok: false, kind: "error", message: "The PIN couldn't be changed. Check the connection and try again." };
      }
    },
    onSuccess: (result) => {
      // A used or dead code is no longer worth pointing the caregiver back to.
      if (result.ok || result.kind === "expired") forgetPinResetCode(queryClient);
      if (result.ok) void queryClient.invalidateQueries({ queryKey: PARENTAL_CONTROLS_QUERY_KEY });
    },
  });
}
