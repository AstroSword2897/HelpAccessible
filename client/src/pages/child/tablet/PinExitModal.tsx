import { useEffect } from "react";
import { usePinEntry } from "@/hooks/use-pin-entry";
import { useVerifyParentalPin } from "@/hooks/use-parental-controls";
import { PinEntryPad } from "./PinEntryPad";

export function PinExitModal({
  open,
  title = "Caregiver PIN required",
  description = "Enter the PIN to leave the tablet.",
  onClose,
  onVerified,
}: {
  open: boolean;
  title?: string;
  description?: string;
  onClose: () => void;
  onVerified: (pin: string) => void;
}) {
  const { mutateAsync: verifyPin } = useVerifyParentalPin();
  const entry = usePinEntry(verifyPin, onVerified);

  useEffect(() => {
    if (open) entry.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pin-exit-modal-title"
    >
      <div className="bg-card border rounded-2xl shadow-2xl w-full max-w-sm p-6 space-y-4">
        <div>
          <h2 id="pin-exit-modal-title" className="font-semibold text-lg">
            {title}
          </h2>
          <p className="text-sm text-muted-foreground mt-1">{description}</p>
        </div>
        <PinEntryPad
          pin={entry.pin}
          maxLength={entry.maxLength}
          error={entry.error}
          lockedUntil={entry.lockedUntil}
          isPending={entry.isPending}
          onDigit={entry.addDigit}
          onBackspace={entry.backspace}
          onSubmit={entry.submit}
          onCancel={onClose}
        />
      </div>
    </div>
  );
}
