import {
  stepDownHelp,
  buildGrowthEvent,
  type ComplexityLevel,
  type DomainId,
  type GrowthEvent,
  type HelpLevel,
  type LapThemeId,
  type SubdomainId,
  type TrialResult,
} from "@shared/learn-and-play";
import { readHighWater, trialPipeline } from "@/services/learn-and-play/trialPipeline";
import { trackLapEvent } from "@/lib/learn-and-play/analytics";

export interface TrialChoiceResult {
  selectedOptionId: string;
  correct: boolean;
  firstResponseLatencyMs: number;
}

export interface CompleteActivityTrialInput {
  childId: number;
  domainId: DomainId;
  subdomainId: SubdomainId;
  plannedLevel: ComplexityLevel;
  independentLevel: ComplexityLevel;
  helpLevel: HelpLevel;
  promptStepCount: number;
  themeId: LapThemeId | string;
  choice: TrialChoiceResult;
}

/**
 * Growth-oriented trial result for the quest UI.
 * Includes legacy fields for callers that still read starsTotal / levelUp directly.
 */
export interface CompleteActivityTrialResult extends GrowthEvent {
  finalHelp: HelpLevel;
  promptStepCount: number;
  steppedDown: boolean;
}

/**
 * Single entry for ActivityPlay trial completion: mismatch gate → help step →
 * TrialResult → pipeline (persist, stars, high-water, level-up) → GrowthEvent.
 */
export async function completeActivityTrial(
  input: CompleteActivityTrialInput,
): Promise<CompleteActivityTrialResult> {
  trialPipeline.startTrial({
    plannedLevel: input.plannedLevel,
    independentLevel: input.independentLevel,
  });

  let finalHelp = input.helpLevel;
  let steps = input.promptStepCount;
  let steppedDown = false;
  if (!input.choice.correct) {
    const next = stepDownHelp(input.helpLevel);
    steppedDown = next !== input.helpLevel;
    finalHelp = next;
    steps = input.promptStepCount + (steppedDown ? 1 : 0);
    if (steppedDown) trackLapEvent("help_stepped_down", { help: finalHelp });
  }

  const trial: TrialResult = {
    trialId: crypto.randomUUID(),
    childId: input.childId,
    domainId: input.domainId,
    subdomainId: input.subdomainId,
    plannedLevel: input.plannedLevel,
    selectedOptionId: input.choice.selectedOptionId,
    correct: input.choice.correct,
    startedAtMs: Date.now() - input.choice.firstResponseLatencyMs,
    firstResponseLatencyMs: input.choice.firstResponseLatencyMs,
    endedAtMs: Date.now(),
    finalHelpLevel: finalHelp,
    promptStepCount: steps,
    errorCorrectionCount: input.choice.correct ? 0 : 1,
    didFade: steps > 0 && input.choice.correct,
    context: "game",
    themeId: input.themeId,
  };

  const previousHighWater = readHighWater(input.childId, input.domainId);
  const nextIndependent = (
    input.choice.correct && finalHelp === "INDEPENDENT"
      ? Math.min(5, input.independentLevel + 1)
      : input.independentLevel
  ) as ComplexityLevel;
  const isLevelUp = nextIndependent > previousHighWater;

  const completed = await trialPipeline.completeTrial({
    trial,
    previousHighWater,
    nextIndependent,
    isLevelUp,
  });

  const growth = buildGrowthEvent({
    starsTotal: completed.starsTotal,
    starsAwarded: completed.earn.starsAwarded,
    correct: input.choice.correct,
    helpLevel: finalHelp,
    didFade: trial.didFade,
    levelUp: completed.levelUp,
    domainId: input.domainId,
    subdomainId: input.subdomainId,
  });

  return {
    ...growth,
    finalHelp,
    promptStepCount: steps,
    steppedDown,
  };
}
