import type { AacHotspot, AacTileKind } from "./types";

export type GridPhrase = {
  tileId: string;
  label: string;
  speak: string;
  kind?: AacTileKind;
  routeTo?: "crisis";
  adaptiveSignal?: "distress" | "regulation";
  painCategory?: "location" | "quality" | "severity";
};

/** Build normalized hotspot rectangles on a uniform grid within a content band. */
export function gridHotspots(
  page: number,
  phrases: GridPhrase[],
  opts: {
    cols: number;
    bandTop?: number;
    bandBottom?: number;
    marginX?: number;
    gap?: number;
  },
): AacHotspot[] {
  const cols = opts.cols;
  const bandTop = opts.bandTop ?? 0.12;
  const bandBottom = opts.bandBottom ?? 0.88;
  const marginX = opts.marginX ?? 0.04;
  const gap = opts.gap ?? 0.012;
  const rows = Math.ceil(phrases.length / cols);
  const bandHeight = bandBottom - bandTop;
  const cellH = (bandHeight - gap * (rows - 1)) / rows;
  const cellW = (1 - marginX * 2 - gap * (cols - 1)) / cols;

  return phrases.map((p, index) => {
    const row = Math.floor(index / cols);
    const col = index % cols;
    return {
      tileId: p.tileId,
      page,
      x: marginX + col * (cellW + gap),
      y: bandTop + row * (cellH + gap),
      w: cellW,
      h: cellH,
      label: p.label,
      speak: p.speak,
      kind: p.kind ?? "phrase",
      routeTo: p.routeTo,
      adaptiveSignal: p.adaptiveSignal,
      painCategory: p.painCategory,
    };
  });
}

export const ALPHABET_LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");

export function alphabetHotspots(page: number): AacHotspot[] {
  // Matches the printable alphabet boards: 9 / 8 / 9 with middle row inset.
  const rows: string[][] = [
    "ABCDEFGHI".split(""),
    "JKLMNOPQ".split(""),
    "RSTUVWXYZ".split(""),
  ];
  const bandTop = 0.18;
  const bandBottom = 0.72;
  const marginX = 0.06;
  const gap = 0.012;
  const rowCount = rows.length;
  const bandHeight = bandBottom - bandTop;
  const cellH = (bandHeight - gap * (rowCount - 1)) / rowCount;
  const maxCols = 9;
  const cellW = (1 - marginX * 2 - gap * (maxCols - 1)) / maxCols;

  const hotspots: AacHotspot[] = [];
  rows.forEach((letters, row) => {
    const rowWidth = letters.length * cellW + (letters.length - 1) * gap;
    const startX = (1 - rowWidth) / 2;
    letters.forEach((letter, col) => {
      hotspots.push({
        tileId: `letter-${letter.toLowerCase()}`,
        page,
        x: startX + col * (cellW + gap),
        y: bandTop + row * (cellH + gap),
        w: cellW,
        h: cellH,
        label: letter,
        speak: letter,
        kind: "letter",
      });
    });
  });
  return hotspots;
}
