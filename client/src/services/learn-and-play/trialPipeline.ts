import {
  MismatchError,
  buildEconomySnapshot,
  calculateStars,
  detectRankUp,
  isMismatch,
  mergeHighWater,
  storageKeyForChild,
  type ComplexityLevel,
  type DomainId,
  type HelpLevel,
  type LevelUpEvent,
  type StarEarnRecord,
  type SubdomainId,
  type TrialResult,
} from "@shared/learn-and-play";
import { trackLapEvent } from "@/lib/learn-and-play/analytics";
import { enqueueTrial } from "@/lib/learn-and-play/offlineQueue";

export class TrialPipeline {
  startTrial(input: {
    plannedLevel: ComplexityLevel;
    independentLevel: ComplexityLevel;
    override?: { reason: string };
  }): void {
    if (isMismatch(input.plannedLevel, input.independentLevel) && !input.override) {
      throw new MismatchError(input.plannedLevel, input.independentLevel);
    }
    if (input.override) {
      trackLapEvent("mismatch_override", {
        planned: input.plannedLevel,
        independent: input.independentLevel,
        reason: input.override.reason,
      });
    }
  }

  async completeTrial(input: {
    trial: TrialResult;
    previousHighWater: ComplexityLevel;
    nextIndependent: ComplexityLevel;
    isLevelUp: boolean;
  }): Promise<{ earn: StarEarnRecord; levelUp: LevelUpEvent | null; starsTotal: number }> {
    const { trial } = input;
    await enqueueTrial(trial);
    trackLapEvent("trial_completed", { trialId: trial.trialId });

    const stars = trial.correct
      ? calculateStars(trial.finalHelpLevel, trial.didFade, input.isLevelUp)
      : 0;
    const snapshot = buildEconomySnapshot(
      trial.finalHelpLevel,
      trial.didFade,
      input.isLevelUp && trial.correct,
    );
    const earn: StarEarnRecord = {
      earnId: crypto.randomUUID(),
      childId: trial.childId,
      trialId: trial.trialId,
      starsAwarded: stars,
      awardedAtIso: new Date().toISOString(),
      economySnapshot: snapshot,
    };
    const starsTotal =
      stars > 0 ? appendEarn(trial.childId, earn) : readStarsTotal(trial.childId);
    if (stars > 0) trackLapEvent("stars_awarded", { stars, trialId: trial.trialId });

    const highWater = mergeHighWater(input.previousHighWater, input.nextIndependent);
    writeHighWater(trial.childId, trial.domainId, highWater);

    const levelUp = trial.correct
      ? detectRankUp({
          domainId: trial.domainId,
          subdomainId: trial.subdomainId,
          previousHighWater: input.previousHighWater,
          nextIndependent: input.nextIndependent,
          finalHelp: trial.finalHelpLevel,
          didFade: trial.didFade,
        })
      : null;
    if (levelUp) trackLapEvent("rank_up", { toLevel: levelUp.toLevel });

    return { earn, levelUp, starsTotal };
  }
}

export const trialPipeline = new TrialPipeline();

function appendEarn(childId: number, earn: StarEarnRecord): number {
  const key = storageKeyForChild(childId, "earns");
  const starsKey = storageKeyForChild(childId, "stars");
  try {
    const existing = JSON.parse(localStorage.getItem(key) || "[]") as StarEarnRecord[];
    if (existing.some((e) => e.trialId === earn.trialId)) {
      return Number(localStorage.getItem(starsKey)) || 0;
    }
    existing.push(earn);
    localStorage.setItem(key, JSON.stringify(existing));
    const total = existing.reduce((n, e) => n + e.starsAwarded, 0);
    localStorage.setItem(starsKey, String(total));
    return total;
  } catch {
    return earn.starsAwarded;
  }
}

function writeHighWater(childId: number, domainId: DomainId, level: ComplexityLevel) {
  try {
    localStorage.setItem(storageKeyForChild(childId, `highWater:${domainId}`), String(level));
  } catch {
    /* ignore */
  }
}

export function readHighWater(childId: number, domainId: DomainId): ComplexityLevel {
  try {
    const n = Number(localStorage.getItem(storageKeyForChild(childId, `highWater:${domainId}`)));
    if (n >= 1 && n <= 5) return n as ComplexityLevel;
  } catch {
    /* ignore */
  }
  return 1;
}

function readStarsTotal(childId: number): number {
  try {
    return Number(localStorage.getItem(storageKeyForChild(childId, "stars"))) || 0;
  } catch {
    return 0;
  }
}
