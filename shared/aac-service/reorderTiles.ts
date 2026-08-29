/**
 * Pure AAC board reorder — inference may only shuffle tiles inside a frequency tier.
 * See docs/adr/005-aac-inference-confidence.md.
 */

export type AacFrequencyTier = "daily" | "sometimes" | "rare";

export interface RankableTile {
  tileId: string;
  frequencyTier: AacFrequencyTier;
}

export interface ReorderTilesInput<T extends RankableTile> {
  tiles: readonly T[];
  rankedTileIds: readonly string[];
  confidence: number;
  threshold: number;
}

export interface ReorderTilesResult<T extends RankableTile> {
  tiles: T[];
  rankingApplied: boolean;
  fallbackReason?: "low_confidence" | "empty_candidates" | "tier_violation";
  tierViolations: string[];
}

const TIER_ORDER: readonly AacFrequencyTier[] = ["daily", "sometimes", "rare"];

function stableTierIndex(tier: AacFrequencyTier): number {
  const i = TIER_ORDER.indexOf(tier);
  return i === -1 ? TIER_ORDER.length : i;
}

/**
 * Detect ranked ids that would move a tile into a different frequency-tier group
 * than its catalog position implies (cross-tier permutation).
 */
export function findTierViolations<T extends RankableTile>(
  tiles: readonly T[],
  rankedTileIds: readonly string[],
): string[] {
  const byId = new Map(tiles.map((t) => [t.tileId, t]));
  const catalogIds = tiles.map((t) => t.tileId);
  const catalogSet = new Set(catalogIds);
  const rankedOnBoard = rankedTileIds.filter((id) => catalogSet.has(id));

  const violations: string[] = [];
  const used = new Set<string>();
  let rankCursor = 0;

  for (const catalogId of catalogIds) {
    const catalogTile = byId.get(catalogId);
    if (!catalogTile) continue;

    while (rankCursor < rankedOnBoard.length && used.has(rankedOnBoard[rankCursor]!)) {
      rankCursor += 1;
    }
    const proposedId = rankedOnBoard[rankCursor];
    if (!proposedId) break;

    const proposed = byId.get(proposedId);
    if (!proposed) {
      rankCursor += 1;
      continue;
    }

    if (proposed.frequencyTier !== catalogTile.frequencyTier) {
      violations.push(
        `${proposedId}: inferred tier ${proposed.frequencyTier} into slot of ${catalogId} (${catalogTile.frequencyTier})`,
      );
    }
    used.add(proposedId);
    rankCursor += 1;
  }

  return violations;
}

/**
 * Reorder tiles within each frequency tier using `rankedTileIds`.
 * Tiles not mentioned in the rank list keep catalog-relative order at the end of their tier.
 * Never moves a tile across tiers. If confidence is below threshold, returns catalog order.
 */
export function reorderTilesWithinTiers<T extends RankableTile>(
  input: ReorderTilesInput<T>,
): ReorderTilesResult<T> {
  const { tiles, rankedTileIds, confidence, threshold } = input;

  if (tiles.length === 0) {
    return { tiles: [], rankingApplied: false, fallbackReason: "empty_candidates", tierViolations: [] };
  }

  if (!(confidence >= threshold)) {
    return {
      tiles: [...tiles],
      rankingApplied: false,
      fallbackReason: "low_confidence",
      tierViolations: [],
    };
  }

  const violations = findTierViolations(tiles, rankedTileIds);
  if (violations.length > 0) {
    return {
      tiles: [...tiles],
      rankingApplied: false,
      fallbackReason: "tier_violation",
      tierViolations: violations,
    };
  }

  const rankIndex = new Map<string, number>();
  rankedTileIds.forEach((id, i) => {
    if (!rankIndex.has(id)) rankIndex.set(id, i);
  });

  const byTier = new Map<AacFrequencyTier, T[]>();
  for (const tile of tiles) {
    const list = byTier.get(tile.frequencyTier) ?? [];
    list.push(tile);
    byTier.set(tile.frequencyTier, list);
  }

  const reordered: T[] = [];
  const tiersPresent = [...byTier.keys()].sort((a, b) => stableTierIndex(a) - stableTierIndex(b));

  for (const tier of tiersPresent) {
    const group = byTier.get(tier) ?? [];
    const sorted = [...group].sort((a, b) => {
      const ai = rankIndex.get(a.tileId);
      const bi = rankIndex.get(b.tileId);
      if (ai == null && bi == null) return 0;
      if (ai == null) return 1;
      if (bi == null) return -1;
      return ai - bi;
    });
    reordered.push(...sorted);
  }

  return { tiles: reordered, rankingApplied: true, tierViolations: [] };
}
