import { useEffect, useReducer } from "react";
import { useQuery, type QueryClient } from "@tanstack/react-query";

/**
 * PIN-1 §9: remembers that a reset code is out, for this browser tab only, so reopening "Forgot your PIN?" doesn't
 * send a second code (a new send voids the one the caregiver already holds). Holds the masked address and the expiry,
 * never the code. The server's expiry check stays the real gate; this only decides what the screen offers.
 */
export const PIN_RESET_CODE_RECORD_KEY = ["pinResetCodeRecord"] as const;

export type PinResetCodeRecord = { sentTo: string; expiresAt: number };

export function rememberPinResetCode(queryClient: QueryClient, sentTo: string, expiresInMinutes: number): void {
  const record: PinResetCodeRecord = { sentTo, expiresAt: Date.now() + expiresInMinutes * 60_000 };
  queryClient.setQueryData(PIN_RESET_CODE_RECORD_KEY, record);
}

export function forgetPinResetCode(queryClient: QueryClient): void {
  queryClient.setQueryData(PIN_RESET_CODE_RECORD_KEY, null);
}

/** The record while its code is still live, else null. Re-renders by itself when the code runs out. */
export function useLivePinResetCode(): PinResetCodeRecord | null {
  const { data } = useQuery<PinResetCodeRecord | null>({
    queryKey: PIN_RESET_CODE_RECORD_KEY,
    queryFn: () => null,
    enabled: false,
    staleTime: Infinity,
    gcTime: Infinity,
  });
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const record = data ?? null;
  const live = record != null && record.expiresAt > Date.now();

  useEffect(() => {
    if (!live || record == null) return;
    const timer = setTimeout(rerender, Math.max(0, record.expiresAt - Date.now()));
    return () => clearTimeout(timer);
  }, [live, record]);

  return live ? record : null;
}
