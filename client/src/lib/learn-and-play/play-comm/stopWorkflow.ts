import { NEUTRAL_STOP_OPTIONS, type NeutralStopOption } from "@shared/learn-and-play/play-comm";

export type TabletInteractionState = "active" | "resting";

export interface StopRequestedOutcome {
  interactionState: "resting";
  preserveDraft: true;
  showNeutralStopOptions: true;
  supportMode: false;
  /** Never `/support` — Stop does not navigate. */
  navigateTo: null;
  emitAdaptive: "STOP_REQUESTED";
  options: readonly NeutralStopOption[];
}

/**
 * Learner Stop: emit STOP_REQUESTED (caller), rest, keep draft, show neutral options.
 * Does not force a support workflow or navigate to /support.
 */
export function applyStopRequested(): StopRequestedOutcome {
  return {
    interactionState: "resting",
    preserveDraft: true,
    showNeutralStopOptions: true,
    supportMode: false,
    navigateTo: null,
    emitAdaptive: "STOP_REQUESTED",
    options: NEUTRAL_STOP_OPTIONS,
  };
}

export interface NeutralStopResolution {
  interactionState: TabletInteractionState;
  supportMode: false;
  /** Existing Wouter paths only — never `/support`. */
  navigateTo: string | null;
  /** Explicit overlay only when the learner picks open_support. */
  openSupportOverlay: boolean;
  /** V1-6: "Stay quietly" opens the quiet screen (silent, still; Help, No, All done and "I'm ready"). */
  openQuietScreen: boolean;
  /** V1-6: "Go home" returns Talk to the child's home board, page 1, with the message cleared. */
  returnToHomeBoard: boolean;
  preserveDraft: true;
}

export function resolveNeutralStopOption(option: NeutralStopOption): NeutralStopResolution {
  const base = {
    interactionState: "resting" as const,
    supportMode: false as const,
    navigateTo: null,
    openSupportOverlay: false,
    openQuietScreen: false,
    returnToHomeBoard: false,
    preserveDraft: true as const,
  };
  switch (option) {
    case "stay_quietly":
      return { ...base, openQuietScreen: true };
    case "go_home":
      // From Playtime this still returns to Talk; on Talk the tablet also goes back to the home board (V1-6).
      return { ...base, navigateTo: "/child?mode=talk", returnToHomeBoard: true };
    case "open_support":
      return { ...base, openSupportOverlay: true };
    case "close_app":
      // V1-6: shown as "Keep going". It only closes the choices; the child carries on where they were.
      return { ...base, interactionState: "active" };
    default: {
      const _never: never = option;
      return _never;
    }
  }
}

export function stopForcesSupportWorkflow(outcome: StopRequestedOutcome): boolean {
  return outcome.navigateTo === "/support" || outcome.showNeutralStopOptions !== true;
}
