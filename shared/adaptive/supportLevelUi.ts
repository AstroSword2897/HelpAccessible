export type AdaptiveSupportLevel = 1 | 2 | 3;

export type SupportLevelUi = {
  level: AdaptiveSupportLevel;
  helpAmount: "low" | "moderate" | "high";
  density: "compact" | "comfortable" | "spacious";
  columnReduction: 0 | 1 | 2;
  tileMinHeightRem: number;
  supportWordMinSizePx: number;
  showTalkInstruction: boolean;
};

const SUPPORT_LEVEL_UI: Record<AdaptiveSupportLevel, SupportLevelUi> = {
  1: {
    level: 1,
    helpAmount: "low",
    density: "compact",
    columnReduction: 0,
    tileMinHeightRem: 6.5,
    supportWordMinSizePx: 72,
    showTalkInstruction: false,
  },
  2: {
    level: 2,
    helpAmount: "moderate",
    density: "comfortable",
    columnReduction: 1,
    tileMinHeightRem: 7.5,
    supportWordMinSizePx: 80,
    showTalkInstruction: false,
  },
  3: {
    level: 3,
    helpAmount: "high",
    density: "spacious",
    columnReduction: 2,
    tileMinHeightRem: 9,
    supportWordMinSizePx: 88,
    showTalkInstruction: true,
  },
};

export function normalizeSupportLevel(value: number | null | undefined): AdaptiveSupportLevel {
  const numericLevel = typeof value === "number" && Number.isFinite(value) ? value : 2;
  return Math.max(1, Math.min(3, Math.round(numericLevel))) as AdaptiveSupportLevel;
}

export function supportLevelUi(value: number | null | undefined): SupportLevelUi {
  return SUPPORT_LEVEL_UI[normalizeSupportLevel(value)];
}
