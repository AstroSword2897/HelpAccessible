import { CORE40_CATALOG, core40PriorityTable, type Core40Symbol } from "./catalog";

export const AAC_SHADOW_MAX_SLOTS = 6 as const;

export const AAC_SHADOW_W_RECENCY = 0.65 as const;
export const AAC_SHADOW_W_CORE = 0.35 as const;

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
  catalog?: readonly Core40Symbol[];
  /** When Quiet Mode symbolSetSize is top12, pass top12 ids or slice catalog. */
  symbolIdAllowlist?: readonly string[];
}

/**
 * Recency in the current context window, plus a small boost when the symbol's
 * tags overlap the explicit context tags. No ML, no adaptive state vector.
 */
export function recencyInContext(
  symbol: Core40Symbol,
  contextTagIds: readonly string[],
  recency: readonly SymbolRecencyEntry[] | undefined,
): number {
  const recencyScore = recency?.find((row) => row.symbolId === symbol.id)?.recencyScore ?? 0;
  const inContext =
    contextTagIds.length > 0 && symbol.tags.some((tag) => contextTagIds.includes(tag));
  return recencyScore + (inContext ? 0.05 : 0);
}

/**
 * Convert the static Core 40 priority table (1 = highest) into a 0–1 weight.
 */
export function corePriorityWeight(symbolId: string, table: Readonly<Record<string, number>>): number {
  const rank = table[symbolId];
  const values = Object.values(table);
  const maxCore = Math.max(...values, 1);
  if (rank == null) return 0;
  return 1 - (rank - 1) / maxCore;
}

/**
 * Deterministic AAC shadow ranking:
 *   score = wRecency * recencyInContext + wCore * corePriorityTable
 * maxSlots is hard-coded to 6. No ML. No adaptive state vector inputs.
 */
export function rankAacShadowSlots(input: RankAacShadowInput): Core40Symbol[] {
  const catalog = input.catalog ?? CORE40_CATALOG;
  const allow = input.symbolIdAllowlist ? new Set(input.symbolIdAllowlist) : null;
  const table = core40PriorityTable();

  const scored = catalog
    .filter((s) => (allow ? allow.has(s.id) : true))
    .map((s) => {
      const score =
        AAC_SHADOW_W_RECENCY * recencyInContext(s, input.contextTagIds, input.recency) +
        AAC_SHADOW_W_CORE * corePriorityWeight(s.id, table);
      return { symbol: s, score };
    });

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.symbol.corePriority !== b.symbol.corePriority) {
      return a.symbol.corePriority - b.symbol.corePriority;
    }
    return a.symbol.id.localeCompare(b.symbol.id);
  });

  return scored.slice(0, AAC_SHADOW_MAX_SLOTS).map((row) => row.symbol);
}
