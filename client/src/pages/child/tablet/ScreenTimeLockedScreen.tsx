import { useState } from "react";
import { usePinEntry } from "@/hooks/use-pin-entry";
import { useVerifyParentalPin } from "@/hooks/use-parental-controls";
import { useGrantExtraScreenTime } from "@/hooks/use-screen-time";
import { PinEntryPad } from "./PinEntryPad";
import { ForgotPinPanel } from "./ForgotPinPanel";
import { ForgotPinButton } from "./PinExitModal";
import type { ScreenTimeLockReason } from "@shared/parentalControls";

/**
 * V1-1 banner copy, one entry per lock reason.
 * Intended function: tell the child, neutrally, what the lock restricts (Playtime) and what is
 * still available (Talk). Overall: the old copy ("All done for today!", "It's not tablet time
 * right now") described a whole-tablet lock that hid Talk. The lock now restricts Playtime only,
 * so the wording must not suggest the child has lost the ability to communicate.
 */
const COPY: Record<ScreenTimeLockReason, { title: string; body: string }> = {
  daily_limit: { title: "Playtime is done for today", body: "Talk is still here." },
  outside_window: { title: "Playtime is resting right now", body: "Talk is still here." },
};

/**
 * Lock banner shown above the Talk board — never a replacement for it (review rule 1, V1-1).
 * Intended function: explain the lock and give the caregiver an unlock path (PIN, then exit or
 * +15 minutes). Overall: it owns no tablet mode and hides nothing. ChildTablet decides what is
 * visible; this component only renders a labelled region ("Screen time") whose title is in a
 * polite live region, so screen readers announce a lock that starts mid-session.
 * One PIN entry unlocks a choice of two actions (exit or +15 minutes), same for both lock
 * reasons — grant-extra-time re-verifies the PIN server-side, but reusing the already-entered
 * value here means the caregiver never has to type it twice for one logical unlock.
 */
export function ScreenTimeLockedScreen({
  childId,
  reason,
  onExit,
}: {
  childId: number;
  reason: ScreenTimeLockReason;
  /** Called after caregiver PIN was verified — pass that PIN so child-mode exit can clear the lock. */
  onExit: (pin: string) => void;
}) {
  const [stage, setStage] = useState<"locked" | "unlocking" | "forgot" | "chooseAction">("locked");
  const [verifiedPin, setVerifiedPin] = useState<string | null>(null);
  const [grantError, setGrantError] = useState<string | null>(null);

  const { mutateAsync: verifyPin } = useVerifyParentalPin();
  const { mutateAsync: grantExtra, isPending: granting } = useGrantExtraScreenTime();

  const entry = usePinEntry(verifyPin, (pin) => {
    setVerifiedPin(pin);
    setStage("chooseAction");
  });

  const copy = COPY[reason];

  async function handleGrant() {
    if (!verifiedPin) return;
    setGrantError(null);
    const result = await grantExtra({ childId, pin: verifiedPin });
    if (result.ok) return; // status cache updated; parent re-renders past this screen.
    if (result.kind === "invalid") {
      setGrantError(`Incorrect PIN. ${result.remainingAttempts} attempt(s) left.`);
    } else if (result.kind === "locked") {
      setGrantError("Too many attempts — try again shortly.");
    } else {
      setGrantError(result.message);
    }
    setVerifiedPin(null);
    entry.reset();
    setStage("locked");
  }

  return (
    <section
      aria-label="Screen time"
      className="mx-6 mt-4 flex flex-col items-center gap-3 rounded-2xl border border-sky-200 bg-sky-50 px-6 py-4 text-center"
    >
      <div aria-live="polite">
        <p className="text-lg font-bold">{copy.title}</p>
        <p className="text-muted-foreground">{copy.body}</p>
      </div>

      {stage === "locked" && (
        <>
          {grantError && <p className="text-sm text-destructive">{grantError}</p>}
          <button
            type="button"
            onClick={() => setStage("unlocking")}
            className="rounded-2xl bg-primary px-6 py-3 font-semibold text-primary-foreground"
          >
            Caregiver unlock
          </button>
        </>
      )}

      {stage === "unlocking" && (
        <div className="w-full max-w-sm">
          <PinEntryPad
            pin={entry.pin}
            maxLength={entry.maxLength}
            error={entry.error}
            lockedUntil={entry.lockedUntil}
            isPending={entry.isPending}
            onDigit={entry.addDigit}
            onBackspace={entry.backspace}
            onSubmit={entry.submit}
            onCancel={() => {
              entry.reset();
              setStage("locked");
            }}
          />
          {entry.forgotPinAvailable ? <ForgotPinButton onClick={() => setStage("forgot")} /> : null}
        </div>
      )}

      {stage === "forgot" && (
        <div className="w-full max-w-sm text-left">
          {/* PIN-1: the new PIN unlocks the same choice as a correctly typed one. */}
          <ForgotPinPanel
            onBack={() => setStage("unlocking")}
            onReset={(newPin) => {
              setVerifiedPin(newPin);
              setStage("chooseAction");
            }}
          />
        </div>
      )}

      {stage === "chooseAction" && (
        <div className="flex flex-col gap-3 w-full max-w-xs">
          <button
            type="button"
            onClick={() => {
              if (verifiedPin) onExit(verifiedPin);
            }}
            className="h-12 rounded-xl border font-semibold hover:bg-muted"
          >
            Exit to Home
          </button>
          <button
            type="button"
            onClick={() => void handleGrant()}
            disabled={granting}
            className="h-12 rounded-xl bg-primary text-primary-foreground font-semibold disabled:opacity-50"
          >
            {granting ? "Adding time…" : "+15 more minutes"}
          </button>
        </div>
      )}
    </section>
  );
}
