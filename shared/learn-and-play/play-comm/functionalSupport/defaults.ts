import type { CommunicationModality } from "../types";

export type DefaultSupportResponseId =
  | "break"
  | "stop"
  | "help"
  | "more_time"
  | "pause"
  | "quiet"
  | "space"
  | "different_way";

export interface DefaultSupportTrayItem {
  id: DefaultSupportResponseId;
  label: string;
  /** Maps onto existing LearnerSupportAction when present. */
  learnerSupportAction?:
    | "break_requested"
    | "stop_requested"
    | "help_requested"
    | "more_time_requested";
  enabledModalities: Array<CommunicationModality | "direct_touch">;
}

/** Footer strip defaults when no FunctionalSupportPlan is active (4–8 items). */
export const DEFAULT_FAST_SUPPORT_TRAY: readonly DefaultSupportTrayItem[] = [
  {
    id: "break",
    label: "Break",
    learnerSupportAction: "break_requested",
    enabledModalities: ["direct_touch", "aac_symbol", "spoken", "typed"],
  },
  {
    id: "stop",
    label: "Stop",
    learnerSupportAction: "stop_requested",
    enabledModalities: ["direct_touch", "aac_symbol", "spoken", "typed"],
  },
  {
    id: "help",
    label: "Help",
    learnerSupportAction: "help_requested",
    enabledModalities: ["direct_touch", "aac_symbol", "spoken", "typed"],
  },
  {
    id: "more_time",
    label: "More time",
    learnerSupportAction: "more_time_requested",
    enabledModalities: ["direct_touch", "aac_symbol", "spoken", "typed"],
  },
  {
    id: "pause",
    label: "Pause",
    enabledModalities: ["direct_touch", "aac_symbol", "spoken"],
  },
  {
    id: "quiet",
    label: "Quiet",
    enabledModalities: ["direct_touch", "aac_symbol", "spoken"],
  },
  {
    id: "space",
    label: "Space",
    enabledModalities: ["direct_touch", "aac_symbol", "spoken"],
  },
  {
    id: "different_way",
    label: "Different way",
    enabledModalities: ["direct_touch", "aac_symbol", "spoken", "typed"],
  },
] as const;

export function defaultFastSupportTray(): DefaultSupportTrayItem[] {
  return DEFAULT_FAST_SUPPORT_TRAY.map((item) => ({ ...item, enabledModalities: [...item.enabledModalities] }));
}
