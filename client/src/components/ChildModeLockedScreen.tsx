import { useState } from "react";
import { useParentalControls } from "@/hooks/use-parental-controls";
import { useExitChildMode } from "@/hooks/use-child-mode";
import { PinExitModal } from "@/pages/child/tablet/PinExitModal";

/**
 * Rendered by ProtectedRoute (AU-PLAY-01) in place of a caregiver-only page while a session is
 * in child mode. Reuses the tablet's existing PIN-exit flow so there is one PIN experience, not
 * two — the only difference is what happens on success (here, the originally-requested
 * caregiver page renders once childMode.active flips false, rather than navigating to /child).
 */
export function ChildModeLockedScreen() {
  const { data: parentalControls } = useParentalControls();
  const { mutateAsync: exitChildMode, isPending } = useExitChildMode();
  const [showPin, setShowPin] = useState(false);

  return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-6 bg-background text-foreground px-6 text-center">
      <p className="text-lg font-semibold">A child is using this tablet</p>
      <p className="text-muted-foreground max-w-sm">
        This area is only available to caregivers. Confirm it's you to continue.
      </p>
      {parentalControls?.pinLockEnabled ? (
        <>
          <button
            type="button"
            onClick={() => setShowPin(true)}
            className="rounded-2xl bg-primary px-6 py-3 font-semibold text-primary-foreground"
          >
            Enter caregiver PIN
          </button>
          <PinExitModal
            open={showPin}
            title="Caregiver PIN required"
            description="Enter the PIN to leave Playtime."
            onClose={() => setShowPin(false)}
            onVerified={(pin) => {
              setShowPin(false);
              void exitChildMode(pin);
            }}
          />
        </>
      ) : (
        <button
          type="button"
          disabled={isPending}
          onClick={() => void exitChildMode(undefined)}
          className="rounded-2xl bg-primary px-6 py-3 font-semibold text-primary-foreground disabled:opacity-50"
        >
          I'm the caregiver — continue
        </button>
      )}
    </div>
  );
}
