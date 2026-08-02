import type { CommunicationIntentKey } from "@shared/schema";

export type TabletMode = "communicate" | "prompts" | "games";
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
