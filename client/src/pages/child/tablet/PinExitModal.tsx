import { useEffect, useState } from "react";
import { usePinEntry } from "@/hooks/use-pin-entry";
import { useVerifyParentalPin } from "@/hooks/use-parental-controls";
import { PinEntryPad } from "./PinEntryPad";
import { ForgotPinPanel } from "./ForgotPinPanel";
import { useLivePinResetCode } from "@/lib/pinResetCodeRecord";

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
  // PIN-1: "Forgot your PIN?" swaps the keypad for the emailed-code form.
  const [forgot, setForgot] = useState(false);

  useEffect(() => {
    if (open) setForgot(false);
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
          <p className="text-sm text-muted-foreground mt-1">
            {forgot ? "Reset the PIN with a code from your email." : description}
          </p>
        </div>
        {forgot ? (
          <ForgotPinPanel onBack={() => setForgot(false)} onReset={onVerified} />
        ) : (
          <>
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
            {entry.forgotPinAvailable ? <ForgotPinButton onClick={() => setForgot(true)} /> : null}
          </>
        )}
      </div>
    </div>
  );
}

/** PIN-1 §9: while an emailed code is still live, point back to the code form so the code isn't typed as a PIN. */
export function ForgotPinButton({ onClick }: { onClick: () => void }) {
  const liveCode = useLivePinResetCode();
  return (
    <button type="button" onClick={onClick} className="w-full text-sm font-medium text-primary underline underline-offset-4">
      {liveCode ? "Enter the code from your email" : "Forgot your PIN?"}
    </button>
  );
}
