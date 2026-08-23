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
