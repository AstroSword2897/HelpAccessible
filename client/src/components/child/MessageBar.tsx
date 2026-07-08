import { Button } from "@/components/ui/button";
import { Volume2, X } from "lucide-react";

type MessageBarProps = {
  message: string;
  onSpeak: () => void;
  onClear: () => void;
  disabled?: boolean;
};

export function MessageBar({ message, onSpeak, onClear, disabled }: MessageBarProps) {
  return (
    <div className="w-full max-w-5xl mx-auto shrink-0 rounded-xl border border-slate-200 bg-white/95 p-3 flex items-center gap-3">
      <p className="flex-1 text-lg font-medium text-foreground min-h-[1.5rem] truncate" aria-live="polite">
        {message || "Tap tiles to build a message…"}
      </p>
      <Button type="button" variant="outline" size="sm" disabled={disabled || !message} onClick={onClear}>
        <X className="w-4 h-4 mr-1" />
        Clear
      </Button>
      <Button type="button" size="sm" disabled={disabled || !message} onClick={onSpeak}>
        <Volume2 className="w-4 h-4 mr-1" />
        Speak
      </Button>
    </div>
  );
}
