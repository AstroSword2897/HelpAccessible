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
  HELP_ME_SAY_MORE_ANALYTICS_PREFIX,
  HELP_ME_SAY_MORE_EVENTS,
  buildHelpMeSayMoreSuggestions,
} from "./helpMeSayMore";
export type {
  HelpMeSayMoreEventName,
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
  AAC_SHADOW_W_RECENCY,
  AAC_SHADOW_W_CORE,
  recencyInContext,
  corePriorityWeight,
  rankAacShadowSlots,
} from "./aac-shadow";
export type {
  Core40Symbol,
  AacShadowRankingRule,
  RankAacShadowInput,
  SymbolRecencyEntry,
} from "./aac-shadow";

export {
  LOW_CONFIDENCE_THRESHOLD,
  MIC_SILENCE_TIMEOUT_MS,
  TRANSCRIPT_CHIP_COPY,
  createSpeechSession,
  tapMic,
  speechCaptured,
  speechCaptureEndedWithoutResult,
  tapAacSymbol,
  tapHelpMeSayMore,
  rejectTranscript,
  confirmChildSegmentsForSend,
  clearSpeechSession,
  latestSpokenSegment,
  transcriptChipState,
} from "./speechSession";
export type { SpeechSession, SpeechSessionState, TranscriptChipState } from "./speechSession";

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

export {
  PARTNER_PROMPT_BLOCKLIST,
  STATIC_PARTNER_PROMPTS,
  promptContainsBlockedLanguage,
  findMatchingPlanResponse,
  resolvePartnerMirrorCopy,
} from "./partnerPrompts";
export type {
  PartnerMirrorCopy,
  PartnerMirrorEvent,
  PartnerMirrorPlan,
  PartnerMirrorPlanResponse,
} from "./partnerPrompts";

export {
  SAID_WHAT_THEY_MEANT_STORAGE_SUFFIX,
  SAID_WHAT_THEY_MEANT_VALUES,
  SAID_WHAT_THEY_MEANT_COMPOSITE_BLOCKLIST,
  isSaidWhatTheyMeantValue,
  assertSaidWhatTheyMeantIsolated,
} from "./saidWhatTheyMeant";
export type { SaidWhatTheyMeantValue, SaidWhatTheyMeantRating } from "./saidWhatTheyMeant";

export {
  REVIEW_COPY_INFERENCE_BLOCKLIST,
  reviewCopyContainsInference,
  assertObservableReviewCopy,
} from "./reviewQueueCopy";
export type { ObservableReviewCopy } from "./reviewQueueCopy";

export {
  playCommDraftInputSchema,
  playCommSendInputSchema,
  playCommAacShadowQuerySchema,
  playCommAacExpansionsQuerySchema,
  playCommSupportPlanWriteInputSchema,
  playCommSupportPlansQuerySchema,
  playCommDraftResponseSchema,
  playCommAacShadowResponseSchema,
  playCommHelpMeSayMoreResponseSchema,
  playCommEventAcceptedSchema,
  playCommSupportPlanListResponseSchema,
  playCommSupportPlanWriteResponseSchema,
  playCommListFunctionalSupportEventsQuerySchema,
  playCommListFunctionalSupportEventsResponseSchema,
} from "./apiContracts";
export type { PlayCommDraftInput, PlayCommSupportPlanWriteInput } from "./apiContracts";
