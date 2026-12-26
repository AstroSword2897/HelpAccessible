import { useCallback, useState } from "react";
import { isForgotPinAvailable, PARENTAL_PIN_MAX_FAILED_ATTEMPTS } from "@shared/parentalControls";

const MAX_PIN_LENGTH = 6;
const MIN_PIN_LENGTH = 4;

// Discriminated on `kind`, not `status`: a catch-all branch typed `status: number` would
// structurally overlap the 401/423 literal branches and break narrowing (a real bug hit
// during implementation — TS couldn't tell the branches apart after `result.status === 401`).
export type PinVerifyOutcome =
  | { ok: true }
  | { ok: false; kind: "invalid"; remainingAttempts: number }
  | { ok: false; kind: "locked"; lockedUntil: string }
  | { ok: false; kind: "error"; message: string };

/**
 * Generic PIN-entry state machine. Takes an injectable `verify` so different callers can point
 * the same digit-pad UX at different endpoints (plain verify vs. verify-and-grant-extra-time)
 * without asking the user to enter the PIN twice for one logical action.
 */
export function usePinEntry(
  verify: (pin: string) => Promise<PinVerifyOutcome>,
  /** Receives the entered PIN so a caller can reuse it for one immediate follow-up call
   *  (e.g. grant-extra-time) without asking the user to type it twice. */
  onVerified: (pin: string) => void,
) {
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [lockedUntil, setLockedUntil] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);
  // PIN-1: wrong tries the server has counted, worked out from its `remainingAttempts`.
  const [failedAttempts, setFailedAttempts] = useState(0);

  const reset = useCallback(() => {
    setPin("");
    setError(null);
    setLockedUntil(null);
    setIsPending(false);
    setFailedAttempts(0);
  }, []);

  const addDigit = useCallback(
    (digit: string) => {
      if (lockedUntil || pin.length >= MAX_PIN_LENGTH) return;
      setPin((prev) => prev + digit);
    },
    [lockedUntil, pin.length],
  );

  const backspace = useCallback(() => {
    if (lockedUntil) return;
    setPin((prev) => prev.slice(0, -1));
  }, [lockedUntil]);

  const submit = useCallback(async () => {
    if (lockedUntil || pin.length < MIN_PIN_LENGTH || isPending) return;
    setError(null);
    setIsPending(true);
    try {
      const result = await verify(pin);
      if (result.ok) {
        onVerified(pin);
        return;
      }
      setPin("");
      if (result.kind === "invalid") {
        setFailedAttempts(Math.max(0, PARENTAL_PIN_MAX_FAILED_ATTEMPTS - result.remainingAttempts));
        setError(
          `Incorrect PIN. ${result.remainingAttempts} attempt${result.remainingAttempts === 1 ? "" : "s"} left.`,
        );
      } else if (result.kind === "locked") {
        setLockedUntil(result.lockedUntil);
      } else {
        setError(result.message);
      }
    } catch {
      setPin("");
      setError("Could not verify PIN. Try again.");
    } finally {
      setIsPending(false);
    }
  }, [lockedUntil, pin, isPending, verify, onVerified]);

  /** PIN-1: show "Forgot your PIN?" — same rule the server enforces on POST /pin/forgot. */
  const forgotPinAvailable = isForgotPinAvailable(failedAttempts, lockedUntil ? new Date(lockedUntil) : null);

  return {
    pin,
    error,
    lockedUntil,
    isPending,
    forgotPinAvailable,
    addDigit,
    backspace,
    submit,
    reset,
    maxLength: MAX_PIN_LENGTH,
  };
}
