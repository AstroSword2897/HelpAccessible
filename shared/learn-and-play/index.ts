export type {
  ComplexityLevel,
  HelpLevel,
  PromptOrdinal,
  RankLabel,
  TrialContext,
  CCFSnapshot,
  GameStateProjection,
  TrialResult,
  StarEarnRecord,
  LevelUpEvent,
} from "./types";
export { PROMPT_LEVEL_MAX } from "./types";

export {
  TAXONOMY_SCHEMA_VERSION,
  DOMAIN_IDS,
  DOMAINS,
  SUBDOMAIN_IDS,
  SUBDOMAINS,
  subdomainsForDomain,
  domainForSubdomain,
  isDomainId,
  isSubdomainId,
} from "./taxonomy";
export type { DomainId, SubdomainId } from "./taxonomy";

export {
  LEVEL_TO_RANK,
  HELP_ENERGY_PERCENT,
  HELP_BASE_STARS,
  HELP_TO_ORDINAL,
  HELP_STEP_DOWN,
  HELP_LEVELS,
  COMPLEXITY_LEVELS,
  rankLabelForLevel,
  energyPercentForHelp,
  baseStarsForHelp,
  promptOrdinalForHelp,
  helpForOrdinal,
  stepDownHelp,
} from "./mapping";

export { STAR_ECONOMY, calculateStars, buildEconomySnapshot } from "./economy";
export type { StarEconomyConfig } from "./economy";

export {
  rollupDomainIndependentLevel,
  rollupDomainSupportedLevel,
  nextTargetLevel,
  projectGameState,
} from "./project";

export { isMismatch, mismatchDetail, MismatchError } from "./guards";
export { learnerFacingRankLevel, mergeHighWater } from "./highWater";
export { detectRankUp } from "./rankUpDetector";

export {
  RUBRIC_SCHEMA_VERSION,
  RUBRIC_CRITERION_IDS,
  RUBRIC_CRITERIA,
  RUBRIC_CELLS,
  rubricCell,
} from "./rubric";
export type { RubricCriterionId } from "./rubric";

export {
  getScoringConfig,
  DEFAULT_SCORING_CONFIG,
  computeSDI,
  computeLPI,
  computeDCS,
  computeCI,
  computeCS,
  computeGR,
  exceedsMdc,
} from "./scoring";
export type { IndexResult, IndexStatus, ScoringConfig } from "./scoring";

export { LAP_ANALYTICS_EVENTS, isLapAnalyticsEvent } from "./analytics";
export type { LapAnalyticsEvent } from "./analytics";

export {
  defaultThemeFromInterests,
  LAP_THEME_IDS,
} from "./interestThemeMap";
export type { LapThemeId, LapThemeOverride } from "./themeRegistry";
export {
  coerceLapThemeId,
  FALLBACK_THEME_ID,
  IA_AFFINITY_INDEPENDENT_THRESHOLD,
  isLapThemeId,
  themeLabel,
} from "./themeRegistry";
export type { LapThemeResolutionSource } from "./themeRegistry";
export { resolveLapTheme } from "./resolveLapTheme";
export type { ResolveLapThemeInput, ResolvedLapTheme } from "./resolveLapTheme";
export { collectIaIndependentLevels } from "./collectIaIndependentLevels";
export {
  allRequiredAssetPaths,
  layerAssetPath,
  themeBackgroundPath,
  PRIORITY_SCENE_DOMAINS,
} from "./assetRegistry";
export { resolveSceneLayers, PRIORITY_DOMAINS, isPriorityDomain } from "./sceneRegistry";

export { mockSnapshotsForChild } from "./fixtures/mockSnapshots";
export { demoGameOnlyTrial, asComplexityLevel } from "./fixtures/demoTrials";

export { storageKeyForChild } from "./storageKeys";

export { buildQuestMetadata, unlockedAbilityName } from "./quest";
export type { QuestMetadata } from "./quest";

export { resolveActivityDefinition } from "./activityDefinition";
export type { ActivityDefinition, ActivityOption } from "./activityDefinition";

export {
  assertSyntheticMailbox,
  assertSyntheticRumSafe,
  buildSyntheticRum,
  chooseLikeKid,
  createRng,
  humanLatencyMs,
  scriptForPersona,
} from "./syntheticUsers";
export type {
  KidStyle,
  KidTap,
  PlaytimeSyntheticScript,
  SyntheticRumPayload,
  ThemeChoice,
} from "./syntheticUsers";


export {
  formatLevelLabel,
  buildRewardEvent,
  buildCapabilityUpdate,
  buildAchievement,
  buildGrowthEvent,
} from "./growthEvent";
export type {
  RewardEvent,
  RewardEventType,
  CapabilityUpdate,
  Achievement,
  GrowthEvent,
} from "./growthEvent";

/** My World / Playtime communication support (play-comm). */
export * from "./play-comm";
