import { CORE40_CATALOG } from "@shared/learn-and-play/play-comm";
import type { LearnerSupportAction } from "@shared/instructional-safety/learnerSupportActions";

/**
 * The core support words Talk always shows (V1-3), in display order. Each is an existing Core 40
 * symbol: Talk adds no vocabulary of its own, it guarantees these are reachable without Learn & Play.
 */
export const TALK_SUPPORT_WORD_IDS = ["help", "break", "stop", "no", "more_time", "all_done"] as const;

export type TalkSupportWordId = (typeof TALK_SUPPORT_WORD_IDS)[number];

export interface TalkSupportWord {
  id: TalkSupportWordId;
  label: string;
  /** Set for support requests; No and All done are communication, not requests for support. */
  learnerSupportAction?: LearnerSupportAction;
}

const SUPPORT_ACTIONS: Partial<Record<TalkSupportWordId, LearnerSupportAction>> = {
  help: "help_requested",
  break: "break_requested",
  stop: "stop_requested",
  more_time: "more_time_requested",
};

export function talkSupportWords(): TalkSupportWord[] {
  return TALK_SUPPORT_WORD_IDS.map((id) => {
    const symbol = CORE40_CATALOG.find((s) => s.id === id);
    if (!symbol) throw new Error(`Talk support word "${id}" is missing from the Core 40 catalog`);
    const action = SUPPORT_ACTIONS[id];
    return { id, label: symbol.label, ...(action ? { learnerSupportAction: action } : {}) };
  });
}
