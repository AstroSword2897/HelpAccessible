import type { ReactNode } from "react";
import { useTier } from "@/lib/motion/MotionTierContext";
import { cn } from "@/lib/utils";

interface TalkTileProps {
  label: string;
  onActivate: () => void;
  icon?: ReactNode;
  className?: string;
}

/**
 * Board tile base (docs/UI_REFRESH.md guardrails 1-2). The press is CSS only (.ui-pressable), so the
 * handler runs on the same click with no added delay, and the tile never moves in the grid.
 */
export function TalkTile({ label, onActivate, icon, className }: TalkTileProps) {
  const tier = useTier();
  return (
    <button
      type="button"
      data-tier={tier}
      onClick={onActivate}
      className={cn(
        "ui-pressable flex min-h-16 min-w-16 flex-col items-center justify-center gap-1 rounded-[var(--radius-card)]",
        "border border-border bg-card px-3 py-2 text-base font-semibold text-foreground",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        className,
      )}
    >
      {icon ? <span aria-hidden="true">{icon}</span> : null}
      <span>{label}</span>
    </button>
  );
}
