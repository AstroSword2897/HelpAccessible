import { useCallback, useState } from "react";
import {
  DEFAULT_SCORING_CONFIG,
  baseStarsForHelp,
  energyPercentForHelp,
  stepDownHelp,
  type HelpLevel,
} from "@shared/learn-and-play";

export function useHelpEnergy(initial: HelpLevel = "INDEPENDENT") {
  const [currentLevel, setCurrentLevel] = useState<HelpLevel>(initial);
  const [stepCount, setStepCount] = useState(0);

  const stepDown = useCallback(() => {
    setCurrentLevel((prev) => {
      const next = stepDownHelp(prev);
      if (next !== prev) setStepCount((c) => c + 1);
      return next;
    });
  }, []);

  const reset = useCallback(() => {
    setCurrentLevel("INDEPENDENT");
    setStepCount(0);
  }, []);

  return {
    currentLevel,
    energyPercent: energyPercentForHelp(currentLevel),
    starsEligible: baseStarsForHelp(currentLevel),
    promptStepCount: stepCount,
    stepDown,
    reset,
    latencyThresholdMs: DEFAULT_SCORING_CONFIG.helpStepLatencyMs,
  };
}
