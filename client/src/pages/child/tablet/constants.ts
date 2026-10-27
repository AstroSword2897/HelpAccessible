import type { GameChallenge } from "./types";
import type { Prompt } from "@shared/schema";

export const ACTIVE_BOARD_STORAGE_PREFIX = "auxel_active_board_v1:";

export function activeBoardStorageKey(childId: number) {
  return `${ACTIVE_BOARD_STORAGE_PREFIX}${childId}`;
}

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

export function getPromptOptions(prompt: Prompt, maxChoices = 4): string[] {
  const options = Array.isArray(prompt.options)
    ? prompt.options.filter((option): option is string => typeof option === "string")
    : [];
  const choiceLimit = Number.isFinite(maxChoices)
    ? Math.max(1, Math.min(4, Math.round(maxChoices)))
    : 4;

  if (options.length <= choiceLimit) return options;

  const visibleOptions = options.slice(0, choiceLimit);
  const expectedResponse = prompt.expectedResponse;
  if (options.includes(expectedResponse) && !visibleOptions.includes(expectedResponse)) {
    visibleOptions[visibleOptions.length - 1] = expectedResponse;
  }

  return visibleOptions;
}
