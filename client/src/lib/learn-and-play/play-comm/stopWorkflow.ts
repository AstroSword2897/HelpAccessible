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
  preserveDraft: true;
}

export function resolveNeutralStopOption(option: NeutralStopOption): NeutralStopResolution {
  switch (option) {
    case "stay_quietly":
      return {
        interactionState: "resting",
        supportMode: false,
        navigateTo: null,
        openSupportOverlay: false,
        preserveDraft: true,
      };
    case "go_home":
      return {
        interactionState: "resting",
        supportMode: false,
        navigateTo: "/child?mode=talk",
        openSupportOverlay: false,
        preserveDraft: true,
      };
    case "open_support":
      return {
        interactionState: "resting",
        supportMode: false,
        navigateTo: null,
        openSupportOverlay: true,
        preserveDraft: true,
      };
    case "close_app":
      // V1-3: "Close" ends the activity and rests on Talk. It used to go to /welcome, the caregiver
      // onboarding page, which took a child off the tablet.
      return {
        interactionState: "resting",
        supportMode: false,
        navigateTo: "/child?mode=talk",
        openSupportOverlay: false,
        preserveDraft: true,
      };
    default: {
      const _never: never = option;
      return _never;
    }
  }
}

export function stopForcesSupportWorkflow(outcome: StopRequestedOutcome): boolean {
  return outcome.navigateTo === "/support" || outcome.showNeutralStopOptions !== true;
}
