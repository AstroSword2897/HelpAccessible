export type CommunicationModality =
  | "spoken"
  | "aac_symbol"
  | "typed"
  | "photo"
  | "gesture"
  | "manual_sign"
  | "object"
  | "partner_assisted"
  | "precomposed_phrase";

export type MessageSegmentAuthor = "child" | "partner" | "system_suggestion";

export type MessageSegmentStatus = "draft" | "unconfirmed" | "confirmed" | "rejected";

export type CommunicationOutputMode = "visual" | "speech_output" | "both" | "none";

export interface MessageSegment {
  id: string;
  modality: CommunicationModality;
  content?: string;
  symbolIds?: string[];
  mediaId?: string;
  author: MessageSegmentAuthor;
  status: MessageSegmentStatus;
  confidence?: number;
  contextTagIds?: string[];
  capturedAt: string;
}

export interface CommunicationMessage {
  id: string;
  childId: string;
  sessionId: string;
  deviceId: string;
  segments: MessageSegment[];
  childConfirmed: boolean;
  outputMode: CommunicationOutputMode;
  createdAt: string;
}

/** Neutral options shown after learner-requested Stop — never auto-open support. */
export const NEUTRAL_STOP_OPTIONS = [
  "stay_quietly",
  "go_home",
  "open_support",
  "close_app",
] as const;

export type NeutralStopOption = (typeof NEUTRAL_STOP_OPTIONS)[number];
