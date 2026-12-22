import { Button } from "@/components/ui/button";
import { isUiRefreshEnabled } from "@/lib/uiRefreshFlag";
import { Volume2, X } from "lucide-react";

type MessageBarProps = {
  message: string;
  onSpeak: () => void;
  onClear: () => void;
  /** V1-6: when given, a Space key sits before Clear and Speak so spelled words can be separated. */
  onSpace?: () => void;
  disabled?: boolean;
};

const EMPTY_PROMPT = "Tap letters to build a message…";

export function MessageBar({ message, onSpeak, onClear, onSpace, disabled }: MessageBarProps) {
  if (isUiRefreshEnabled()) {
    return (
      <MessageBarRefresh message={message} onSpeak={onSpeak} onClear={onClear} onSpace={onSpace} disabled={disabled} />
    );
  }
  return (
    <div className="w-full max-w-5xl mx-auto shrink-0 rounded-2xl border border-border bg-white/95 px-4 py-3 flex items-center gap-3 shadow-[var(--shadow-premium)]">
      <p className="flex-1 text-lg font-medium text-foreground min-h-[1.5rem] truncate" aria-live="polite">
        {message || EMPTY_PROMPT}
      </p>
      {onSpace ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="rounded-xl min-w-[6rem]"
          disabled={disabled || !message}
          onClick={onSpace}
        >
          Space
        </Button>
      ) : null}
      <Button type="button" variant="outline" size="sm" className="rounded-xl" disabled={disabled || !message} onClick={onClear}>
        <X className="w-4 h-4 mr-1" />
        Clear
      </Button>
      <Button type="button" size="sm" className="rounded-xl" disabled={disabled || !message} onClick={onSpeak}>
        <Volume2 className="w-4 h-4 mr-1" />
        Speak
      </Button>
    </div>
  );
}

/**
 * UI refresh Phase 3 (docs/UI_REFRESH.md): the message sits in a Talk-coloured chip and the buttons are tablet-size.
 * The live region, its text and the button names are the same as the original bar.
 */
function MessageBarRefresh({ message, onSpeak, onClear, onSpace, disabled }: MessageBarProps) {
  return (
    <div
      data-area="talk"
      className="sticky bottom-0 z-10 w-full max-w-5xl mx-auto shrink-0 rounded-[var(--radius-card)] border border-border bg-card px-3 py-3 flex flex-wrap items-center justify-end gap-3 shadow-[var(--shadow-premium)]"
    >
      <div
        data-message-chip
        className="basis-full sm:basis-0 flex-1 min-w-0 rounded-2xl border-2 border-[hsl(var(--area-talk)/0.45)] bg-[hsl(var(--area-talk)/0.1)] px-4 py-3"
      >
        <p className="text-lg sm:text-xl font-semibold text-foreground min-h-[1.75rem] truncate" aria-live="polite">
          {message || EMPTY_PROMPT}
        </p>
      </div>
      {onSpace ? (
        <Button
          type="button"
          variant="outline"
          size="tablet"
          className="rounded-2xl px-6 min-w-[7rem]"
          disabled={disabled || !message}
          onClick={onSpace}
        >
          Space
        </Button>
      ) : null}
      <Button type="button" variant="outline" size="tablet" className="rounded-2xl px-5" disabled={disabled || !message} onClick={onClear}>
        <X className="w-5 h-5 mr-1" aria-hidden />
        Clear
      </Button>
      <Button type="button" variant="pressable" size="tablet" className="rounded-2xl px-5" disabled={disabled || !message} onClick={onSpeak}>
        <Volume2 className="w-5 h-5 mr-1" aria-hidden />
        Speak
      </Button>
    </div>
  );
}
