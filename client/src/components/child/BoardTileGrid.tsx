import type { AacBoard, AacHotspot } from "@shared/communicationBoards";
import { supportLevelUi, type TileRelativeSize } from "@shared/adaptive/supportLevelUi";
import { useState, type CSSProperties, type ReactNode } from "react";
import { iconForTile, iconOrbTone } from "@/lib/aacTileIcons";

type BoardTileGridProps = {
  board: AacBoard;
  pageIndex: number;
  disabled?: boolean;
  /**
   * V1-6: the shared tap gap is running. Symbol tiles look paused (aria-disabled, dimmed); letters and the crisis
   * tile never do, because they are never held back.
   */
  paused?: boolean;
  supportLevel?: number | null;
  onTileTap: (tile: AacHotspot) => void;
  /** V1-9: tile id → this child's picture URL. Only phrase tiles use it; safety, letter and scale tiles never do. */
  tilePictures?: ReadonlyMap<string, string>;
};

const ALPHABET_ROWS = [
  "ABCDEFGHI".split(""),
  "JKLMNOPQ".split(""),
  "RSTUVWXYZ".split(""),
] as const;

type OrbTone = { a: string; b: string; glow: string };

/** V1-10: sizes read by the tile's icon orb, picture and label (set on each tile). */
const TILE_ICON_SIZE = "var(--tile-icon-size)";
const TILE_LABEL_SIZE = "var(--tile-label-size)";

function containerUnitsSupported(): boolean {
  return typeof CSS !== "undefined" && typeof CSS.supports === "function" && CSS.supports("width", "1cqi");
}

/**
 * V1-10 (docs/backlog/V1-10-tile-icons-scale.md): a share of the tile's width, kept between the level's minimum and
 * maximum. Browsers without container units get the minimum, so nothing collapses.
 */
function tileSizeCss(size: TileRelativeSize, fluid: boolean): string {
  return fluid ? `clamp(${size.minRem}rem, ${size.shareCqi}cqi, ${size.maxRem}rem)` : `${size.minRem}rem`;
}

function orbStyle(tone: OrbTone): CSSProperties {
  return {
    ["--orb-a" as string]: tone.a,
    ["--orb-b" as string]: tone.b,
    ["--orb-glow" as string]: tone.glow,
  };
}

function IconOrb({
  tone,
  size = "md",
  children,
}: {
  tone: OrbTone;
  size?: "sm" | "md" | "lg" | "tile";
  children: ReactNode;
}) {
  const sizeClass =
    size === "tile"
      ? "rounded-[22%]"
      : size === "lg"
        ? "h-14 w-14 rounded-[1.1rem]"
        : size === "sm"
          ? "h-8 w-8 rounded-xl"
          : "h-12 w-12 rounded-[1rem]";
  const sizeStyle: CSSProperties = size === "tile" ? { width: TILE_ICON_SIZE, height: TILE_ICON_SIZE } : {};
  return (
    <span className={`aac-icon-orb ${sizeClass}`} style={{ ...orbStyle(tone), ...sizeStyle }}>
      <span className="aac-icon-orb__face" aria-hidden />
      <span className="aac-icon-orb__content">{children}</span>
    </span>
  );
}

export function BoardTileGrid({ board, pageIndex, disabled, paused, supportLevel, onTileTap }: BoardTileGridProps) {
  const tiles = board.hotspots.filter((tile) => tile.page === pageIndex);
  const adaptiveUi = supportLevelUi(supportLevel);
  if (tiles.length === 0) {
    return (
      <div className="h-full flex items-center justify-center text-muted-foreground">
        No tiles on this board yet.
      </div>
    );
  }

  const letters = tiles.every((tile) => tile.kind === "letter");
  if (letters || board.layout === "spell") {
    return (
      <AlphabetGrid
        tiles={tiles}
        disabled={disabled}
        supportLevel={adaptiveUi.level}
        onTileTap={onTileTap}
      />
    );
  }

  const baseColumns = board.id === "simple" ? 3 : board.id === "feelings" || board.id === "pain-scale" ? 5 : 4;
  const cols = Math.max(2, baseColumns - adaptiveUi.columnReduction);
  const fluid = containerUnitsSupported();
  const tileSizes = {
    iconSize: tileSizeCss(adaptiveUi.tileIcon, fluid),
    labelSize: tileSizeCss(adaptiveUi.tileLabel, fluid),
  };

  return (
    <div className="h-full min-h-0 overflow-y-auto pr-1">
      <div
        className="grid gap-3"
        data-adaptive-density={adaptiveUi.density}
        data-adaptive-support-level={adaptiveUi.level}
        style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
      >
        {tiles.map((tile, index) => (
          <SymbolTile
            key={`${tile.page}-${tile.tileId}`}
            tile={tile}
            index={index}
            cols={cols}
            minHeightRem={adaptiveUi.tileMinHeightRem}
            {...tileSizes}
            disabled={disabled}
            pictureUrl={tile.kind === "phrase" ? tilePictures?.get(tile.tileId) : undefined}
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
  supportLevel,
  onTileTap,
}: {
  tiles: AacHotspot[];
  disabled?: boolean;
  supportLevel: 1 | 2 | 3;
  onTileTap: (tile: AacHotspot) => void;
}) {
  const byLetter = new Map(tiles.map((t) => [t.label.toUpperCase(), t]));

  return (
    <div
      className="h-full min-h-0 flex flex-col items-center justify-center gap-3 p-2 overflow-y-auto"
      data-adaptive-support-level={supportLevel}
    >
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
                className={`aac-letter-key rounded-2xl font-bold text-slate-800 tablet-button-press focus:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-60 ${
                  supportLevel === 3
                    ? "h-16 w-16 md:h-20 md:w-20 text-2xl md:text-3xl"
                    : supportLevel === 2
                      ? "h-16 w-16 md:h-[4.5rem] md:w-[4.5rem] text-2xl"
                      : "h-14 w-14 md:h-16 md:w-16 text-xl md:text-2xl"
                }`}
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

/** The crisis tile is never paused or held back (D3: Crisis Engine unchanged). */
export function isCrisisTile(tile: AacHotspot): boolean {
  return tile.kind === "safety" && tile.routeTo === "crisis";
}

function SymbolTile({
  tile,
  index,
  cols,
  minHeightRem,
  iconSize,
  labelSize,
  disabled,
  pictureUrl,
  onTileTap,
}: {
  tile: AacHotspot;
  index: number;
  cols: number;
  minHeightRem: number;
  iconSize: string;
  labelSize: string;
  disabled?: boolean;
  pictureUrl?: string;
  onTileTap: (tile: AacHotspot) => void;
}) {
  const Icon = iconForTile(tile.tileId);
  // A picture that fails to load falls back to the standard icon until its URL changes.
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const showPicture = pictureUrl !== undefined && failedUrl !== pictureUrl;
  const safety = tile.kind === "safety";
  const tone = safety
    ? { a: "#fecaca", b: "#f87171", glow: "rgba(248, 113, 113, 0.5)" }
    : iconOrbTone(index, cols);

  return (
    <button
      type="button"
      disabled={disabled}
      aria-label={tile.label}
      aria-disabled={paused ? true : undefined}
      onClick={() => onTileTap(tile)}
      style={{
        minHeight: `${minHeightRem}rem`,
        // The tile is the size container its icon and label are measured against.
        containerType: "inline-size",
        ["--tile-icon-size" as string]: iconSize,
        ["--tile-label-size" as string]: labelSize,
      }}
      className={`flex flex-col items-center justify-center gap-2.5 p-3 rounded-2xl border bg-white text-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_8px_20px_-12px_rgba(15,23,42,0.12)] tablet-button-press transition-[transform,box-shadow,border-color] duration-200 hover:border-slate-300 hover:shadow-[0_2px_4px_rgba(15,23,42,0.06),0_12px_28px_-14px_rgba(15,23,42,0.18)] focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:opacity-60 disabled:cursor-not-allowed select-none ${
        safety ? "border-red-200" : "border-slate-200/90"
      } ${paused ? "opacity-60" : ""}`}
    >
      {showPicture ? (
        // Decorative: the button's label already names the tile.
        <img
          src={pictureUrl}
          alt=""
          loading="lazy"
          decoding="async"
          draggable={false}
          onError={() => setFailedUrl(pictureUrl)}
          style={{ width: TILE_ICON_SIZE, height: TILE_ICON_SIZE }}
          className="rounded-[22%] object-cover border border-slate-200 bg-slate-50"
        />
      ) : (
        <IconOrb tone={tone} size="tile">
          <Icon
            className="text-slate-800"
            style={{ width: `calc(${TILE_ICON_SIZE} * 0.5)`, height: `calc(${TILE_ICON_SIZE} * 0.5)` }}
            strokeWidth={1.9}
            aria-hidden
          />
        </IconOrb>
      )}
      <span
        className="font-semibold leading-snug text-center break-words text-slate-800"
        style={{ fontSize: TILE_LABEL_SIZE }}
      >
        {tile.label}
      </span>
    </button>
  );
}
