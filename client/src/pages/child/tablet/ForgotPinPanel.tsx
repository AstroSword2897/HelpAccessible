import { useEffect, useRef, useState, type FormEvent } from "react";
import { PARENTAL_PIN_RESET_CODE_PATTERN, PIN_PATTERN } from "@shared/parentalControls";
import { useRequestPinResetCode, useResetPinWithCode } from "@/hooks/use-parental-controls";
import { useLivePinResetCode } from "@/lib/pinResetCodeRecord";

/** Why the code form is showing: a code sent on opening, one already out (no new send), or a resend. */
type CodeNotice = { kind: "fresh"; minutes: number } | { kind: "reused" } | { kind: "resent" };

function worksUntil(expiresAt: number): string {
  return new Date(expiresAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

/**
 * PIN-1 (docs/backlog/PIN-1-forgot-pin-email-reset.md): "Forgot your PIN?".
 * Intended function: email the caregiver a one-time code, then let them choose a new PIN with it. The PIN itself is a
 * one-way hash and can't be emailed. Overall: opening the panel sends the code (the button press is the request);
 * on success the caller carries on with the new PIN, as if it had been typed correctly.
 * §9: only one live code at a time. While an earlier code is still live, opening the panel shows the form and sends
 * nothing, because a new send voids the code the caregiver already holds. Only "Send a new code" replaces it.
 */
export function ForgotPinPanel({ onBack, onReset }: { onBack: () => void; onReset: (newPin: string) => void }) {
  const { mutateAsync: requestCode, isPending: sending } = useRequestPinResetCode();
  const { mutateAsync: resetPin, isPending: saving } = useResetPinWithCode();
  const live = useLivePinResetCode();
  const [notice, setNotice] = useState<CodeNotice | null>(null);
  const [hadLiveCode, setHadLiveCode] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [newPin, setNewPin] = useState("");
  const [newPinAgain, setNewPinAgain] = useState("");
  const firstSend = useRef(false);

  async function send(isResend: boolean) {
    setStatus(null);
    const result = await requestCode();
    if (result.ok) {
      setNotice(isResend ? { kind: "resent" } : { kind: "fresh", minutes: result.expiresInMinutes });
      setCode("");
    } else {
      setStatus(result.message);
    }
  }

  useEffect(() => {
    if (firstSend.current) return;
    firstSend.current = true;
    if (live) {
      setNotice({ kind: "reused" });
      return;
    }
    void send(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (live) setHadLiveCode(true);
  }, [live]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!PARENTAL_PIN_RESET_CODE_PATTERN.test(code)) return setStatus("The code from the email is 6 digits.");
    if (!PIN_PATTERN.test(newPin)) return setStatus("The new PIN must be 4 to 6 digits.");
    if (newPin !== newPinAgain) return setStatus("The two new PINs don't match.");
    setStatus(null);
    const result = await resetPin({ code, pin: newPin });
    if (result.ok) return onReset(newPin);
    if (result.kind === "wrong_code") {
      setStatus(
        `That code is not right. ${result.remainingAttempts} ${result.remainingAttempts === 1 ? "try" : "tries"} left. ` +
          "Use the code from the newest email.",
      );
      return;
    }
    setStatus(result.message);
  }

  const fieldClass = "w-full h-11 rounded-xl border px-3 text-lg tracking-widest";

  return (
    <div className="space-y-4">
      <div aria-live="polite" className="text-sm space-y-1">
        {sending && !live ? <p>Sending a code to your email…</p> : null}
        {live && notice ? <CodeNoticeText notice={notice} sentTo={live.sentTo} expiresAt={live.expiresAt} /> : null}
        {!live && hadLiveCode && !sending ? <p>This code has run out. Tap Send a new code.</p> : null}
        {status ? (
          <p className="text-destructive" role="alert">
            {status}
          </p>
        ) : null}
      </div>

      {live ? (
        <form className="space-y-3" onSubmit={submit} noValidate>
          <label className="block text-sm font-medium">
            <span>Code from your email</span>
            <input
              className={fieldClass}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
            />
          </label>
          <label className="block text-sm font-medium">
            <span>New PIN</span>
            <input
              className={fieldClass}
              type="password"
              value={newPin}
              onChange={(e) => setNewPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
              inputMode="numeric"
              autoComplete="new-password"
              maxLength={6}
            />
          </label>
          <label className="block text-sm font-medium">
            <span>New PIN again</span>
            <input
              className={fieldClass}
              type="password"
              value={newPinAgain}
              onChange={(e) => setNewPinAgain(e.target.value.replace(/\D/g, "").slice(0, 6))}
              inputMode="numeric"
              autoComplete="new-password"
              maxLength={6}
            />
          </label>
          <button
            type="submit"
            disabled={saving}
            className="w-full h-12 rounded-xl bg-primary text-primary-foreground font-semibold disabled:opacity-50"
          >
            {saving ? "Saving…" : "Set new PIN"}
          </button>
        </form>
      ) : null}

      <div className="flex justify-between gap-3">
        <button type="button" onClick={onBack} className="h-11 px-4 rounded-xl border text-sm font-medium hover:bg-muted">
          Back
        </button>
        <button
          type="button"
          onClick={() => void send(true)}
          disabled={sending}
          className="h-11 px-4 rounded-xl border text-sm font-medium hover:bg-muted disabled:opacity-50"
        >
          {sending ? "Sending…" : "Send a new code"}
        </button>
      </div>
    </div>
  );
}

function CodeNoticeText({ notice, sentTo, expiresAt }: { notice: CodeNotice; sentTo: string; expiresAt: number }) {
  if (notice.kind === "reused") {
    return (
      <p>
        We already emailed a 6-digit code to {sentTo}. Use that code: it works until {worksUntil(expiresAt)}. If it
        isn't in your inbox, check spam.
      </p>
    );
  }
  if (notice.kind === "resent") {
    return (
      <>
        <p>A new code is on its way. Use the newest email — earlier codes no longer work.</p>
        <p>We emailed it to {sentTo}. It works until {worksUntil(expiresAt)}.</p>
      </>
    );
  }
  return (
    <p>
      We emailed a 6-digit code to {sentTo}. It expires in {notice.minutes} minutes. If it isn't in your inbox, check
      spam.
    </p>
  );
}
