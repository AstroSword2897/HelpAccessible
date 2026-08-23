import { CORE40_CATALOG, type Core40Symbol } from "./catalog";

export const AAC_SHADOW_MAX_SLOTS = 6 as const;

export type AacShadowRankingRule = "recency_plus_core_priority";

export interface SymbolRecencyEntry {
  symbolId: string;
  /** Higher = more recent / more uses in the current context window. */
  recencyScore: number;
}

export interface RankAacShadowInput {
  contextTagIds: string[];
  /** Recency of use in the current context (optional). */
  recency?: SymbolRecencyEntry[];
  maxSlots?: typeof AAC_SHADOW_MAX_SLOTS | number;
  catalog?: readonly Core40Symbol[];
  /** When Quiet Mode symbolSetSize is top12, pass top12 ids or slice catalog. */
  symbolIdAllowlist?: readonly string[];
}

const W_RECENCY = 0.65;
const W_CORE = 0.35;

/**
 * Deterministic AAC shadow ranking: recency in context + static Core 40 priority.
 * No ML. Lower corePriority number = higher static weight.
 */
export function rankAacShadowSlots(input: RankAacShadowInput): Core40Symbol[] {
  const maxSlots = Math.min(
    Math.max(1, input.maxSlots ?? AAC_SHADOW_MAX_SLOTS),
    AAC_SHADOW_MAX_SLOTS,
  );
  const catalog = input.catalog ?? CORE40_CATALOG;
  const allow = input.symbolIdAllowlist ? new Set(input.symbolIdAllowlist) : null;
  const recencyMap = new Map((input.recency ?? []).map((r) => [r.symbolId, r.recencyScore]));

  const maxCore = Math.max(...catalog.map((s) => s.corePriority), 1);

  const scored = catalog
    .filter((s) => (allow ? allow.has(s.id) : true))
    .filter((s) => {
      if (!input.contextTagIds.length) return true;
      // Soft boost filter: keep all symbols; scoring uses tag overlap below.
      return true;
    })
    .map((s) => {
      const recency = recencyMap.get(s.id) ?? 0;
      const coreNorm = 1 - (s.corePriority - 1) / maxCore;
      const tagBoost =
        input.contextTagIds.length === 0
          ? 0
          : s.tags.some((t) => input.contextTagIds.includes(t))
            ? 0.05
            : 0;
      const score = W_RECENCY * recency + W_CORE * coreNorm + tagBoost;
      return { symbol: s, score };
    });

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.symbol.corePriority !== b.symbol.corePriority) {
      return a.symbol.corePriority - b.symbol.corePriority;
    }
    return a.symbol.id.localeCompare(b.symbol.id);
  });

  return scored.slice(0, maxSlots).map((row) => row.symbol);
}
