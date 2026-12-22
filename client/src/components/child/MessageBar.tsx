import { Button } from "@/components/ui/button";
import { Volume2, X } from "lucide-react";

type MessageBarProps = {
  message: string;
  onSpeak: () => void;
  onClear: () => void;
  /** V1-6: when given, a Space key sits before Clear and Speak so spelled words can be separated. */
  onSpace?: () => void;
  disabled?: boolean;
};

export function MessageBar({ message, onSpeak, onClear, onSpace, disabled }: MessageBarProps) {
  return (
    <div className="w-full max-w-5xl mx-auto shrink-0 rounded-2xl border border-border bg-white/95 px-4 py-3 flex items-center gap-3 shadow-[var(--shadow-premium)]">
      <p className="flex-1 text-lg font-medium text-foreground min-h-[1.5rem] truncate" aria-live="polite">
        {message || "Tap letters to build a message…"}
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
