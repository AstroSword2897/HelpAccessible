import { displayStatusFromPhase } from "../../instructional-safety/masteryPolicy";
import type {
  MasteryCriteria,
  PromptLevel,
  SkillPhase,
  SkillSessionLog,
  SkillStateMap,
  SkillTarget,
} from "./types";

const PROMPT_RANK: Record<PromptLevel, number> = {
  full: 4,
  partial: 3,
  gesture: 2,
  independent: 1,
};

function promptLevelMeetsCriteria(current: PromptLevel, required: PromptLevel): boolean {
  return PROMPT_RANK[current] <= PROMPT_RANK[required];
}

function dominantPromptLevel(sessions: SkillSessionLog[]): PromptLevel {
  if (sessions.length === 0) return "full";
  const counts: Record<PromptLevel, number> = { full: 0, partial: 0, gesture: 0, independent: 0 };
  for (const s of sessions.slice(0, 5)) {
    counts[s.promptLevel] += 1;
  }
  return (Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] as PromptLevel) ?? "full";
}

function computeConsecutiveAccurate(sessions: SkillSessionLog[]): number {
  let count = 0;
  for (const s of sessions) {
    if (!s.responseCorrect) break;
    count += 1;
  }
  return count;
}

function computeConsecutivePartial(sessions: SkillSessionLog[]): number {
  let count = 0;
  for (const s of sessions) {
    if (s.promptLevel !== "partial") break;
    count += 1;
  }
  return count;
}

function resolvePhase(
  state: {
    masteryMet: boolean;
    maintainedSince: Date | null;
    lastSessionDate: Date | null;
    generalizationTrialCount: number;
    accuracyLast5: number | null;
    promptLevel: PromptLevel;
  },
  criteria: MasteryCriteria,
  now: Date,
): SkillPhase {
  const daysSinceLast =
    state.lastSessionDate != null
      ? (now.getTime() - state.lastSessionDate.getTime()) / (24 * 60 * 60 * 1000)
      : Infinity;

  if (state.maintainedSince != null && daysSinceLast > 14) {
    return "maintenance";
  }
  if (state.masteryMet && state.generalizationTrialCount < 3) {
    return "generalization";
  }
  if (state.masteryMet) {
    return "mastery";
  }
  if (
    state.accuracyLast5 != null &&
    state.accuracyLast5 >= criteria.accuracyThreshold &&
    promptLevelMeetsCriteria(state.promptLevel, "partial")
  ) {
    return "fluency";
  }
  return "acquisition";
}

export function computeSkillStateMap(
  targets: SkillTarget[],
  sessions: SkillSessionLog[],
  now: Date = new Date(),
  options?: { autoProgression?: boolean; generalizationApproved?: boolean },
): SkillStateMap {
  const map: SkillStateMap = new Map();

  for (const target of targets) {
    if (target.archivedAt != null) continue;

    const targetSessions = sessions
      .filter((s) => s.skillTargetId === target.id)
      .sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime());

    const last5 = targetSessions.slice(0, 5);
    const accuracyLast5 =
      last5.length >= 5 ? last5.filter((s) => s.responseCorrect).length / last5.length : null;

    const consecutiveAccurateSessions = computeConsecutiveAccurate(targetSessions);
    const consecutivePartialSessions = computeConsecutivePartial(targetSessions);
    const promptDependencyLevel = dominantPromptLevel(targetSessions);
    const lastSessionDate = targetSessions[0]?.occurredAt ?? null;

    const generalizationTrialCount = targetSessions.filter(
      (s) => s.settingFamiliarity === "novel" || s.personFamiliarity === "novel",
    ).length;

    const allKnownSettings =
      targetSessions.length > 0 &&
      targetSessions.every((s) => s.settingFamiliarity === "known");

    const masteryMet =
      consecutiveAccurateSessions >= target.masteryCriteria.consecutiveSessions &&
      (accuracyLast5 ?? 0) >= target.masteryCriteria.accuracyThreshold &&
      promptLevelMeetsCriteria(promptDependencyLevel, target.masteryCriteria.promptLevel);

    let maintainedSince = target.maintainedSince;
    const autoProgression = options?.autoProgression ?? false;
    if (masteryMet && maintainedSince == null && autoProgression) {
      maintainedSince = lastSessionDate;
    }

    const phase = resolvePhase(
      {
        masteryMet,
        maintainedSince,
        lastSessionDate,
        generalizationTrialCount,
        accuracyLast5,
        promptLevel: promptDependencyLevel,
      },
      target.masteryCriteria,
      now,
    );
    const proposedPhase = resolvePhase(
      {
        masteryMet,
        maintainedSince: masteryMet && target.maintainedSince == null ? lastSessionDate : maintainedSince,
        lastSessionDate,
        generalizationTrialCount,
        accuracyLast5,
        promptLevel: promptDependencyLevel,
      },
      target.masteryCriteria,
      now,
    );

    map.set(target.id, {
      targetId: target.id,
      label: target.label,
      domain: target.domain,
      phase,
      promptDependencyLevel,
      masteryMet,
      maintainedSince,
      consecutiveAccurateSessions,
      consecutivePartialSessions,
      accuracyLast5Sessions: accuracyLast5,
      lastSessionDate,
      generalizationTrialCount,
      allKnownSettings,
      notes: [],
      proposedPhase,
      phaseIsProposal: proposedPhase !== phase || (masteryMet && target.maintainedSince == null && !autoProgression),
      displayStatus: displayStatusFromPhase(proposedPhase, {
        generalizationTrialCount,
        generalizationApproved: options?.generalizationApproved ?? false,
      }),
    });
  }

  return map;
}

export type { SkillStateMap };
