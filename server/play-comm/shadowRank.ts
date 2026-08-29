/**
 * Server twin of AAC shadow ranking.
 * Must import the shared pure function — never a copy, never ML, never adaptive state.
 */
export {
  AAC_SHADOW_MAX_SLOTS,
  AAC_SHADOW_W_CORE,
  AAC_SHADOW_W_RECENCY,
  corePriorityWeight,
  rankAacShadowSlots,
  recencyInContext,
} from "@shared/learn-and-play/play-comm/aac-shadow/ranking";
export type {
  AacShadowRankingRule,
  RankAacShadowInput,
  SymbolRecencyEntry,
} from "@shared/learn-and-play/play-comm/aac-shadow/ranking";
