import type { QuietModeDelta } from "@shared/learn-and-play/play-comm";

export interface AdaptiveSensoryBits {
  audioEnabled: boolean;
  visualFeedbackEnabled: boolean;
  communicationAlwaysAvailable?: true;
}

export interface MergedPlayCommPresentation {
  /** Talk/voice — never unmute if adaptive already muted. */
  audioEnabled: boolean;
  nonessentialAudio: "on" | "muted";
  visualFeedbackEnabled: boolean;
  visualDensity: "default" | "reduced";
  animationsEnabled: boolean;
  /** Hard: Quiet Mode and support context never remove Talk/compose. */
  talkAccess: true;
  composeAccess: true;
  moreWordsPathVisible: true;
}

/**
 * Maximum restrictiveness for audio/visual.
 * Adaptive mute wins (never unmute). Quiet Mode never removes Talk/compose.
 */
export function mergeQuietModeWithAdaptive(
  quietDelta: QuietModeDelta | null,
  uiContract: AdaptiveSensoryBits | null,
): MergedPlayCommPresentation {
  const adaptiveAudio = uiContract?.audioEnabled ?? true;
  const adaptiveVisual = uiContract?.visualFeedbackEnabled ?? true;
  const quietOn = quietDelta != null;

  return {
    audioEnabled: adaptiveAudio,
    nonessentialAudio:
      !adaptiveAudio || (quietOn && quietDelta.nonessentialAudio === "muted") ? "muted" : "on",
    visualFeedbackEnabled: adaptiveVisual,
    visualDensity: quietOn ? "reduced" : "default",
    animationsEnabled: quietOn ? false : true,
    talkAccess: true,
    composeAccess: true,
    moreWordsPathVisible: true,
  };
}
