import { useMemo } from "react";
import type { AacBoard } from "@shared/communicationBoards";
import { Button } from "@/components/ui/button";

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
    <div className="flex flex-col gap-4 h-full min-h-0">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 flex-1 min-h-0 overflow-auto">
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
      <p className="text-center text-sm text-muted-foreground">
        Tap a tile on the board image, or use the quick buttons above to describe pain.
      </p>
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
    <div className="rounded-xl border bg-white/90 p-3">
      <h3 className="text-sm font-semibold mb-2">{title}</h3>
      <div className="flex flex-wrap gap-2">
        {options.map((opt) => (
          <Button
            key={opt.tileId}
            type="button"
            size="sm"
            variant="secondary"
            disabled={disabled}
            onClick={() => onPick(opt.label)}
          >
            {opt.label}
          </Button>
        ))}
      </div>
    </div>
  );
}
