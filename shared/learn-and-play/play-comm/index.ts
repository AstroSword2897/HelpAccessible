export type {
  CommunicationModality,
  MessageSegment,
  MessageSegmentAuthor,
  MessageSegmentStatus,
  CommunicationOutputMode,
  CommunicationMessage,
  NeutralStopOption,
} from "./types";
export { NEUTRAL_STOP_OPTIONS } from "./types";

export {
  PLAY_COMM_BANNED_FIELDS,
  PLAY_COMM_BANNED_FIELD_ALIASES,
  PLAY_COMM_BANNED_FIELD_PATTERN,
  findBannedPlayCommField,
  objectHasBannedPlayCommField,
  assertNoBannedPlayCommFields,
  sourceTextMentionsBannedPlayCommField,
  stripBannedPlayCommFieldsShallow,
  isPlayCommBannedFieldKey,
} from "./bannedFields";
export type { PlayCommBannedField, BannedFieldHit } from "./bannedFields";

export { SafetyPolicyViolation } from "./errors";

export {
  QUIET_MODE_REVERSIBLE_ALLOWLIST,
  applyQuietMode,
  applyQuietModeAction,
  restoreQuietMode,
  quietModeCssVars,
  captureDefaultQuietBaseline,
  isQuietModeReversibleAction,
  assertQuietModeReversibleAction,
} from "./quietMode";
export type {
  QuietModeDelta,
  QuietModeBaselineSnapshot,
  QuietModeReversibleAction,
} from "./quietMode";

export {
  communicationModalitySchema,
  messageSegmentSchema,
  communicationMessageSchema,
  messageSegmentAuthorSchema,
  messageSegmentStatusSchema,
  communicationOutputModeSchema,
  neutralStopOptionSchema,
  messageHasChildConfirmedSegment,
} from "./schemas";
export type { MessageSegmentInput, CommunicationMessageInput } from "./schemas";

export {
  functionalSupportEventSchema,
  partnerResponseEventSchema,
  repairActionUsedEventSchema,
} from "./events";
export type {
  FunctionalSupportEvent,
  PartnerResponseEvent,
  RepairActionUsedEvent,
} from "./events";

export {
  REPAIR_ACTIONS,
  REPAIR_RIBBON_DISABLED,
  repairActionById,
  isRepairActionId,
} from "./repairActions";
export type { RepairActionId, RepairAction } from "./repairActions";

export {
  HELP_ME_SAY_MORE_EVENT_PREFIX,
  buildHelpMeSayMoreSuggestions,
} from "./helpMeSayMore";
export type {
  HelpMeSayMoreSuggestion,
  HelpMeSayMoreInput,
  HelpMeSayMorePlan,
  HelpMeSayMorePlanResponse,
} from "./helpMeSayMore";

export {
  CORE40_CATALOG,
  CORE40_BY_ID,
  CORE40_COUNT,
  getCore40Symbol,
  core40PriorityTable,
  AAC_SHADOW_MAX_SLOTS,
  rankAacShadowSlots,
} from "./core40";
export type {
  Core40Symbol,
  AacShadowRankingRule,
  RankAacShadowInput,
  SymbolRecencyEntry,
} from "./core40";

export {
  FUNCTIONAL_SUPPORT_CONTEXTS,
  isFunctionalSupportContext,
  functionalSupportPlanSchema,
  functionalSupportResponseSchema,
  assertExplicitContextSelection,
  selectFunctionalSupportContext,
  DEFAULT_FAST_SUPPORT_TRAY,
  defaultFastSupportTray,
} from "./functionalSupport";
export type {
  FunctionalSupportContext,
  PlanResponseModality,
  FunctionalSupportPlan,
  FunctionalSupportResponse,
  ExplicitContextSelection,
  DefaultSupportResponseId,
  DefaultSupportTrayItem,
} from "./functionalSupport";
