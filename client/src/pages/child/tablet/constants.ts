import type { GameChallenge } from "./types";
import type { Prompt } from "@shared/schema";

export const ASL_DICTIONARY_BASE = "https://www.signasl.org/sign";
export const ACTIVE_BOARD_STORAGE_PREFIX = "auxel_active_board_v1:";

export function activeBoardStorageKey(childId: number) {
  return `${ACTIVE_BOARD_STORAGE_PREFIX}${childId}`;
}

/** American Sign Language – common signs (links to SignASL.org) */
export const ASL_COMMON_SIGNS: Array<{ label: string; signPath: string }> = [
  { label: "Want", signPath: "want" },
  { label: "Help", signPath: "help" },
  { label: "Stop", signPath: "stop" },
  { label: "Sick / Feel bad", signPath: "sick" },
  { label: "More", signPath: "more" },
  { label: "Done / Finish", signPath: "finish" },
  { label: "Yes", signPath: "yes" },
  { label: "No", signPath: "no" },
  { label: "Please", signPath: "please" },
  { label: "Thank you", signPath: "thank-you" },
  { label: "Bathroom", signPath: "bathroom" },
  { label: "Hungry", signPath: "hungry" },
  { label: "Thirsty", signPath: "thirsty" },
  { label: "Hurt / Pain", signPath: "hurt" },
  { label: "Happy", signPath: "happy" },
  { label: "Sad", signPath: "sad" },
  { label: "Scared", signPath: "scared" },
  { label: "Tired", signPath: "tired" },
  { label: "Sorry", signPath: "sorry" },
  { label: "Water", signPath: "water" },
  { label: "Food", signPath: "food" },
  { label: "Mom", signPath: "mother" },
  { label: "Dad", signPath: "father" },
  { label: "I love you", signPath: "i-love-you" },
];

export const GAME_CHALLENGES: GameChallenge[] = [
  {
    label: "Need",
    prompt: "You want a snack. Which button should you use?",
    correctIntent: "need",
  },
  {
    label: "Help",
    prompt: "You cannot open a jar. Which button should you use?",
    correctIntent: "help",
  },
  {
    label: "Stop",
    prompt: "A sound is too loud and you want it to stop. Which button should you use?",
    correctIntent: "refusal",
  },
  {
    label: "Feel Bad",
    prompt: "Your tummy hurts. Which button should you use?",
    correctIntent: "distress",
  },
];

export function getPromptOptions(prompt: Prompt): string[] {
  return Array.isArray(prompt.options)
    ? prompt.options.filter((option): option is string => typeof option === "string")
    : [];
}
