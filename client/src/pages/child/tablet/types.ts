import type { CommunicationIntentKey } from "@shared/schema";

/**
 * Learn and Play are merged into one child-facing "world" surface. The shared
 * adaptive contract still speaks in `prompts` / `games` (see
 * `adaptiveModeSchema`); map with `adaptiveModeForTabletMode` before emitting.
 */
export type TabletMode = "communicate" | "world";
export type CommunicationIntent = CommunicationIntentKey;

export type PromptFeedback = {
  isCorrect: boolean;
  selectedAnswer: string;
};

export type GameChallenge = {
  label: string;
  prompt: string;
  correctIntent: CommunicationIntent;
};

export type GameFeedback = {
  isCorrect: boolean;
  selectedIntent: CommunicationIntent;
};

export type CommunicationCard = {
  intent: CommunicationIntent;
  label: string;
  message: string;
  details: string;
};
