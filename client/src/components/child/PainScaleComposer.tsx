import { useMemo } from "react";
import type { AacBoard } from "@shared/communicationBoards";
import { iconForTile, iconOrbTone } from "@/lib/aacTileIcons";
import type { CSSProperties } from "react";

/** The pain-scale tile that says the child is not hurting (V1-3 §3: never a hard moment). */
export const NO_PAIN_TILE_ID = "no-pain";

type PainScaleComposerProps = {
  board: AacBoard;
  disabled?: boolean;
  /** V1-6: the shared tap gap is running; the picks look paused (aria-disabled, dimmed). */
  paused?: boolean;
  onCompose: (
    statement: string,
    parts: { location?: string; quality?: string; severity?: string },
    reportsPain: boolean,
  ) => void;
};

export function PainScaleComposer({ board, disabled, paused, onCompose }: PainScaleComposerProps) {
  const byCategory = useMemo(() => {
    const location = board.hotspots.filter((h) => h.painCategory === "location");
    const quality = board.hotspots.filter((h) => h.painCategory === "quality");
    const severity = board.hotspots.filter((h) => h.painCategory === "severity");
    return { location, quality, severity };
  }, [board.hotspots]);

  function speakSelection(location?: string, quality?: string, severity?: string) {
    // A severity label already says "pain" ("Severe pain", "No pain"), so it is spoken as it reads.
    const statement = severity ?? (location || quality ? `I have ${location ?? quality} pain` : "I am in pain");
    const noPainLabel = byCategory.severity.find((h) => h.tileId === NO_PAIN_TILE_ID)?.label;
    onCompose(statement, { location, quality, severity }, severity == null || severity !== noPainLabel);
  }

  return (
    <div className="flex flex-col gap-4 h-full min-h-0 overflow-y-auto pr-1">
      <PainCategoryColumn
        title="Where"
        options={byCategory.location}
        disabled={disabled}
        paused={paused}
        toneOffset={0}
        onPick={(label) => speakSelection(label)}
      />
      <PainCategoryColumn
        title="What it feels like"
        options={byCategory.quality}
        disabled={disabled}
        paused={paused}
        toneOffset={2}
        onPick={(label) => speakSelection(undefined, label)}
      />
      <PainCategoryColumn
        title="How strong"
        options={byCategory.severity}
        disabled={disabled}
        paused={paused}
        toneOffset={4}
        onPick={(label) => speakSelection(undefined, undefined, label)}
      />
    </div>
  );
}

function PainCategoryColumn({
  title,
  options,
  disabled,
  paused,
  toneOffset,
  onPick,
}: {
  title: string;
  options: AacBoard["hotspots"];
  disabled?: boolean;
  paused?: boolean;
  toneOffset: number;
  onPick: (label: string) => void;
}) {
  return (
    <div>
      <h3 className="text-sm font-semibold text-muted-foreground mb-2 px-1">{title}</h3>
      <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 gap-2">
        {options.map((opt, index) => {
          const Icon = iconForTile(opt.tileId);
          const tone = iconOrbTone(toneOffset + index, 6);
          const style: CSSProperties = {
            ["--orb-a" as string]: tone.a,
            ["--orb-b" as string]: tone.b,
            ["--orb-glow" as string]: tone.glow,
          };
          return (
            <button
              key={opt.tileId}
              type="button"
              disabled={disabled}
              aria-label={opt.label}
              aria-disabled={paused ? true : undefined}
              onClick={() => onPick(opt.label)}
              className="flex flex-col items-center justify-center gap-1.5 min-h-[4.5rem] p-2 rounded-2xl border border-slate-200/90 bg-white text-slate-800 shadow-sm tablet-button-press hover:border-slate-300 disabled:opacity-60 aria-disabled:opacity-60"
            >
              <span className="aac-icon-orb h-10 w-10 rounded-xl" style={style}>
                <span className="aac-icon-orb__face" aria-hidden />
                <span className="aac-icon-orb__content">
                  <Icon className="h-5 w-5 text-slate-800" strokeWidth={1.9} aria-hidden />
                </span>
              </span>
              <span className="text-xs font-semibold text-center leading-tight">{opt.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
