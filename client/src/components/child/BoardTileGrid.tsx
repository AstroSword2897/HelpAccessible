import type { AacBoard, AacHotspot } from "@shared/communicationBoards";
import { iconForTile, TILE_NEUTRAL_CLASS } from "@/lib/aacTileIcons";

type BoardTileGridProps = {
  board: AacBoard;
  pageIndex: number;
  disabled?: boolean;
  onTileTap: (tile: AacHotspot) => void;
};

const ALPHABET_ROWS = [
  "ABCDEFGHI".split(""),
  "JKLMNOPQ".split(""),
  "RSTUVWXYZ".split(""),
] as const;

export function BoardTileGrid({ board, pageIndex, disabled, onTileTap }: BoardTileGridProps) {
  const tiles = board.hotspots.filter((tile) => tile.page === pageIndex);
  if (tiles.length === 0) {
    return (
      <div className="h-full flex items-center justify-center text-muted-foreground">
        No tiles on this board yet.
      </div>
    );
  }

  const letters = tiles.every((tile) => tile.kind === "letter");
  if (letters || board.layout === "spell") {
    return <AlphabetGrid tiles={tiles} disabled={disabled} onTileTap={onTileTap} />;
  }

  const cols = board.id === "simple" ? 3 : board.id === "feelings" || board.id === "pain-scale" ? 5 : 4;

  return (
    <div className="h-full min-h-0 overflow-y-auto pr-1">
      <div
        className="grid gap-3"
        style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
      >
        {tiles.map((tile) => (
          <SymbolTile
            key={`${tile.page}-${tile.tileId}`}
            tile={tile}
            disabled={disabled}
            onTileTap={onTileTap}
          />
        ))}
      </div>
    </div>
  );
}

function AlphabetGrid({
  tiles,
  disabled,
  onTileTap,
}: {
  tiles: AacHotspot[];
  disabled?: boolean;
  onTileTap: (tile: AacHotspot) => void;
}) {
  const byLetter = new Map(tiles.map((t) => [t.label.toUpperCase(), t]));

  return (
    <div className="h-full min-h-0 flex flex-col items-center justify-center gap-3 p-2">
      {ALPHABET_ROWS.map((row, rowIndex) => (
        <div
          key={rowIndex}
          className="flex flex-wrap justify-center gap-2 md:gap-3"
          style={rowIndex === 1 ? { paddingInline: "1.25rem" } : undefined}
        >
          {row.map((letter) => {
            const tile = byLetter.get(letter);
            if (!tile) return null;
            return (
              <button
                key={letter}
                type="button"
                disabled={disabled}
                aria-label={letter}
                onClick={() => onTileTap(tile)}
                className="h-14 w-14 md:h-16 md:w-16 rounded-2xl border border-border bg-white text-2xl md:text-3xl font-bold text-foreground shadow-[var(--shadow-premium)] tablet-button-press hover:border-primary/40 hover:bg-sky-50/80 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-60"
              >
                {letter}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}

function SymbolTile({
  tile,
  disabled,
  onTileTap,
}: {
  tile: AacHotspot;
  disabled?: boolean;
  onTileTap: (tile: AacHotspot) => void;
}) {
  const Icon = iconForTile(tile.tileId);
  const safety = tile.kind === "safety";
  const surface = safety
    ? "bg-red-50 border-red-300 text-red-800 hover:bg-red-100"
    : TILE_NEUTRAL_CLASS;

  return (
    <button
      type="button"
      disabled={disabled}
      aria-label={tile.label}
      onClick={() => onTileTap(tile)}
      className={`flex flex-col items-center justify-center gap-2.5 min-h-[6.5rem] p-3 rounded-2xl border shadow-[var(--shadow-premium)] tablet-button-press transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:opacity-60 disabled:cursor-not-allowed select-none ${surface}`}
    >
      <span
        className={`flex h-12 w-12 items-center justify-center rounded-xl border ${
          safety ? "bg-white border-red-200 text-red-700" : "bg-muted/60 border-border text-primary"
        }`}
      >
        <Icon className="h-6 w-6" strokeWidth={1.8} aria-hidden />
      </span>
      <span className="text-sm md:text-[0.95rem] font-semibold leading-snug text-center break-words">
        {tile.label}
      </span>
    </button>
  );
}
