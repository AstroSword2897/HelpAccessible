/**
 * Fixed-order repair ribbon — never reorder by frequency/ML.
 * Predictability under stress matters more than optimization.
 */
export const REPAIR_ACTIONS = [
  { id: "not_that", copy: "Not that", iconConcept: "open_hand" },
  { id: "i_mean", copy: "I mean…", iconConcept: "speech_bubble_arrow" },
  { id: "try_again", copy: "Try again", iconConcept: "circular_arrow" },
  { id: "show_choices", copy: "Show choices", iconConcept: "grid" },
  { id: "more_time", copy: "More time", iconConcept: "clock" },
  { id: "help_me_say_it", copy: "Help me say it", iconConcept: "mouth_outline" },
  { id: "i_dont_know", copy: "I don't know", iconConcept: "question_mark" },
  { id: "i_need_quiet", copy: "I need quiet", iconConcept: "muted_speaker" },
  { id: "later", copy: "Later", iconConcept: "skip" },
  { id: "stop", copy: "Stop", iconConcept: "stop_hand" },
] as const;

export type RepairActionId = (typeof REPAIR_ACTIONS)[number]["id"];

export type RepairAction = (typeof REPAIR_ACTIONS)[number];

export function repairActionById(id: string): RepairAction | undefined {
  return REPAIR_ACTIONS.find((a) => a.id === id);
}

export function isRepairActionId(id: string): id is RepairActionId {
  return REPAIR_ACTIONS.some((a) => a.id === id);
}

/** Ribbon is never programmatically disabled. */
export const REPAIR_RIBBON_DISABLED = false as const;
