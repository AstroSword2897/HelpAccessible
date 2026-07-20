import { useMemo } from "react";
import type { AacBoard } from "@shared/communicationBoards";
import { iconForTile } from "@/lib/aacTileIcons";

type PainScaleComposerProps = {
  board: AacBoard;
  disabled?: boolean;
  onCompose: (statement: string, parts: { location?: string; quality?: string; severity?: string }) => void;
};

export function PainScaleComposer({ board, disabled, onCompose }: PainScaleComposerProps) {
  const byCategory = useMemo(() => {
    const location = board.hotspots.filter((h) => h.painCategory === "location");
    const quality = board.hotspots.filter((h) => h.painCategory === "quality");
    const severity = board.hotspots.filter((h) => h.painCategory === "severity");
    return { location, quality, severity };
  }, [board.hotspots]);

  function speakSelection(location?: string, quality?: string, severity?: string) {
    const parts = [quality, severity, location].filter(Boolean);
    const statement =
      parts.length > 0
        ? `I have ${parts.join(", ")} pain`
        : "I am in pain";
    onCompose(statement, { location, quality, severity });
  }

  return (
    <div className="flex flex-col gap-4 h-full min-h-0 overflow-y-auto pr-1">
      <PainCategoryColumn
        title="Where"
        options={byCategory.location}
        disabled={disabled}
        onPick={(label) => speakSelection(label)}
      />
      <PainCategoryColumn
        title="What it feels like"
        options={byCategory.quality}
        disabled={disabled}
        onPick={(label) => speakSelection(undefined, label)}
      />
      <PainCategoryColumn
        title="How strong"
        options={byCategory.severity}
        disabled={disabled}
        onPick={(label) => speakSelection(undefined, undefined, label)}
      />
    </div>
  );
}

function PainCategoryColumn({
  title,
  options,
  disabled,
  onPick,
}: {
  title: string;
  options: AacBoard["hotspots"];
  disabled?: boolean;
  onPick: (label: string) => void;
}) {
  return (
    <div>
      <h3 className="text-sm font-semibold text-muted-foreground mb-2 px-1">{title}</h3>
      <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 gap-2">
        {options.map((opt) => {
          const Icon = iconForTile(opt.tileId);
          return (
            <button
              key={opt.tileId}
              type="button"
              disabled={disabled}
              aria-label={opt.label}
              onClick={() => onPick(opt.label)}
              className="flex flex-col items-center justify-center gap-1.5 min-h-[4.5rem] p-2 rounded-2xl border border-border bg-white text-foreground tablet-button-press hover:bg-sky-50/80 hover:border-primary/35 disabled:opacity-60"
            >
              <Icon className="h-5 w-5 text-primary" strokeWidth={1.8} aria-hidden />
              <span className="text-xs font-semibold text-center leading-tight">{opt.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
