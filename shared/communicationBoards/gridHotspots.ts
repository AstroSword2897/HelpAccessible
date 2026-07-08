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
  const letters = ALPHABET_LETTERS;
  const cols = 9;
  const rows = 3;
  const bandTop = 0.2;
  const bandBottom = 0.75;
  const marginX = 0.06;
  const gap = 0.01;
  const bandHeight = bandBottom - bandTop;
  const cellH = (bandHeight - gap * (rows - 1)) / rows;
  const cellW = (1 - marginX * 2 - gap * (cols - 1)) / cols;

  return letters.map((letter, index) => {
    const row = Math.floor(index / cols);
    const col = index % cols;
    return {
      tileId: `letter-${letter.toLowerCase()}`,
      page,
      x: marginX + col * (cellW + gap),
      y: bandTop + row * (cellH + gap),
      w: cellW,
      h: cellH,
      label: letter,
      speak: letter,
      kind: "letter" as const,
    };
  });
}
