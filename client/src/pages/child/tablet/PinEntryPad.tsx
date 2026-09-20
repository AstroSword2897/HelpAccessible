import { useEffect, useState } from "react";

const DIGITS = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];

function LockoutCountdown({ lockedUntil }: { lockedUntil: string }) {
  const [remainingSec, setRemainingSec] = useState(() =>
    Math.max(0, Math.ceil((new Date(lockedUntil).getTime() - Date.now()) / 1000)),
  );

  useEffect(() => {
    const interval = setInterval(() => {
      setRemainingSec(Math.max(0, Math.ceil((new Date(lockedUntil).getTime() - Date.now()) / 1000)));
    }, 1000);
    return () => clearInterval(interval);
  }, [lockedUntil]);

  const mm = String(Math.floor(remainingSec / 60)).padStart(2, "0");
  const ss = String(remainingSec % 60).padStart(2, "0");

  return (
    <div className="text-center py-4" role="status" aria-live="polite">
      <p className="text-sm font-medium text-destructive">Too many attempts</p>
      <p className="text-3xl font-bold tabular-nums mt-2">
        {mm}:{ss}
      </p>
      <p className="text-sm text-muted-foreground mt-1">Try again once this reaches zero.</p>
    </div>
  );
}

export function PinEntryPad({
  pin,
  maxLength,
  error,
  lockedUntil,
  isPending,
  onDigit,
  onBackspace,
  onSubmit,
  onCancel,
  submitLabel = "Unlock",
}: {
  pin: string;
  maxLength: number;
  error: string | null;
  lockedUntil: string | null;
  isPending: boolean;
  onDigit: (digit: string) => void;
  onBackspace: () => void;
  onSubmit: () => void;
  onCancel?: () => void;
  submitLabel?: string;
}) {
  if (lockedUntil) {
    return <LockoutCountdown lockedUntil={lockedUntil} />;
  }

  return (
    <div className="space-y-4">
      <div className="flex justify-center gap-3" aria-hidden="true">
        {Array.from({ length: maxLength }).map((_, i) => (
          <div
            key={i}
            className={`w-4 h-4 rounded-full border-2 transition-colors ${
              i < pin.length ? "bg-primary border-primary" : "border-muted-foreground/30"
            }`}
          />
        ))}
      </div>
      <div aria-live="polite" className="sr-only">
        {pin.length} of up to {maxLength} digits entered.
      </div>
      {error && (
        <p className="text-sm text-destructive text-center" role="alert">
          {error}
        </p>
      )}
      <div className="grid grid-cols-3 gap-3">
        {DIGITS.map((d) => (
          <button
            key={d}
            type="button"
            onClick={() => onDigit(d)}
            className="h-14 rounded-xl border text-xl font-semibold hover:bg-muted tablet-button-press"
          >
            {d}
          </button>
        ))}
        <button
          type="button"
          onClick={onCancel}
          disabled={!onCancel}
          className="h-14 rounded-xl border text-sm font-medium hover:bg-muted disabled:opacity-0"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={() => onDigit("0")}
          className="h-14 rounded-xl border text-xl font-semibold hover:bg-muted tablet-button-press"
        >
          0
        </button>
        <button
          type="button"
          onClick={onBackspace}
          aria-label="Backspace"
          className="h-14 rounded-xl border text-lg font-medium hover:bg-muted"
        >
          ⌫
        </button>
      </div>
      <button
        type="button"
        onClick={onSubmit}
        disabled={pin.length < 4 || isPending}
        className="w-full h-12 rounded-xl bg-primary text-primary-foreground font-semibold disabled:opacity-50"
      >
        {isPending ? "Checking…" : submitLabel}
      </button>
    </div>
  );
}
