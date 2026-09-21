import { useState } from "react";
import { useLocation } from "wouter";
import { useParentalControls } from "@/hooks/use-parental-controls";
import { useExitChildMode } from "@/hooks/use-child-mode";
import { ApiError } from "@/lib/apiFetch";
import { PinExitModal } from "@/pages/child/tablet/PinExitModal";

/**
 * Rendered by ProtectedRoute (AU-PLAY-01) in place of a caregiver-only page while a session is
 * in child mode. Reuses the tablet's existing PIN-exit flow so there is one PIN experience, not
 * two — the only difference is what happens on success (here, the originally-requested
 * caregiver page renders once childMode.active flips false, rather than navigating to /child).
 *
 * "Go back" returns to the child tablet without exiting Child Mode (no PIN, no caregiver unlock).
 */
export function ChildModeLockedScreen() {
  const [, setLocation] = useLocation();
  const { data: parentalControls, isLoading, isError } = useParentalControls();
  const { mutateAsync: exitChildMode, isPending } = useExitChildMode();
  const [showPin, setShowPin] = useState(false);
  const [exitError, setExitError] = useState<string | null>(null);

  // Honor pinLockEnabled (same as tablet exit + Open dashboard). Fail closed on
  // error/unknown so we never unlock without knowing the setting.
  const requirePin =
    isError || parentalControls == null || parentalControls.pinLockEnabled === true;

  async function exitWithOptionalPin(pin?: string) {
    setExitError(null);
    try {
      await exitChildMode(pin);
    } catch (err) {
      if (err instanceof ApiError && (err.status === 400 || err.status === 401)) {
        setShowPin(true);
        setExitError(err.message);
        return;
      }
      setExitError(err instanceof Error ? err.message : "Could not exit child mode");
    }
  }

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="animate-spin w-8 h-8 border-2 border-primary rounded-full border-t-transparent" />
      </div>
    );
  }

  // After load, requirePin can still be true (pin set / error); loading-only spinner already returned.
  return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-6 bg-background text-foreground px-6 text-center">
      <p className="text-lg font-semibold">A child is using this tablet</p>
      <p className="text-muted-foreground max-w-sm">
        This area is only available to caregivers. Confirm it's you to continue.
      </p>
      {exitError ? (
        <p className="text-sm text-destructive max-w-sm" role="alert">
          {exitError}
        </p>
      ) : null}
      {requirePin ? (
        <>
          <button
            type="button"
            onClick={() => {
              setExitError(null);
              setShowPin(true);
            }}
            className="rounded-2xl bg-primary px-6 py-3 font-semibold text-primary-foreground"
          >
            Enter caregiver PIN
          </button>
          <button
            type="button"
            onClick={() => setLocation("/child")}
            className="text-sm font-medium text-muted-foreground underline-offset-4 hover:underline"
          >
            Go back
          </button>
          <PinExitModal
            open={showPin}
            title="Caregiver PIN required"
            description="Enter the PIN to open the dashboard."
            onClose={() => setShowPin(false)}
            onVerified={(pin) => {
              setShowPin(false);
              void exitWithOptionalPin(pin);
            }}
          />
        </>
      ) : (
        <>
          <button
            type="button"
            disabled={isPending}
            onClick={() => void exitWithOptionalPin(undefined)}
            className="rounded-2xl bg-primary px-6 py-3 font-semibold text-primary-foreground disabled:opacity-50"
          >
            I'm the caregiver — continue
          </button>
          <button
            type="button"
            onClick={() => setLocation("/child")}
            className="text-sm font-medium text-muted-foreground underline-offset-4 hover:underline"
          >
            Go back
          </button>
        </>
      )}
    </div>
  );
}
