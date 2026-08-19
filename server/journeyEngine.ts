import type { IStorage } from "./storage";
import { isInstructionalAutoProgressionEnabled } from "./storage/instructionalSafetyFlags";
import { buildLearnerJourneyResult } from "@shared/behavior/journey";
import type { LearnerProfile, SkillSessionLog, SkillTarget } from "@shared/behavior/journey/types";

export async function assessLearnerJourney(
  storage: IStorage,
  childId: number,
  options?: { windowDays?: number; now?: Date },
) {
  const windowDays = options?.windowDays ?? 28;
  const now = options?.now ?? new Date();

  const [behaviorEvents, tabletEvents, sessions, targets, profileRow, reviewQueue] = await Promise.all([
    storage.listBehaviorEvents(childId, { limit: 200, offset: 0 }),
    storage.listTabletEvents(childId, { limit: 200, offset: 0 }),
    storage.listSkillSessionLogs(childId, { limit: 200 }),
    storage.listSkillTargets(childId),
    storage.getLearnerProfile(childId),
    storage.listInstructionalReviewQueue(childId),
  ]);

  const learnerProfile: LearnerProfile | null = profileRow
    ? {
        childId,
        reinforcerCategories: profileRow.reinforcerCategories,
        regulationStrategies: profileRow.regulationStrategies,
        knownDifficultyContexts: profileRow.knownDifficultyContexts,
        availableSettings: profileRow.availableSettings,
        highAversionTriggers: profileRow.highAversionTriggers,
        updatedAt: profileRow.updatedAt,
      }
    : null;

  const mappedTargets: SkillTarget[] = targets.map((t) => ({
    id: t.id,
    childId: t.childId,
    domain: t.domain as SkillTarget["domain"],
    label: t.label,
    masteryCriteria: t.masteryCriteriaJson,
    maintainedSince: t.maintainedSince,
    createdAt: t.createdAt,
    archivedAt: t.archivedAt,
  }));

  const mappedSessions: SkillSessionLog[] = sessions.map((s) => ({
    id: s.id,
    childId: s.childId,
    skillTargetId: s.skillTargetId,
    occurredAt: s.occurredAt,
    promptLevel: s.promptLevel,
    responseCorrect: s.responseCorrect,
    settingFamiliarity: s.settingFamiliarity,
    personFamiliarity: s.personFamiliarity,
    reinforcerUsed: s.reinforcerUsed,
    notes: s.notes,
  }));

  return buildLearnerJourneyResult({
    childId,
    behaviorEvents,
    tabletEvents,
    sessions: mappedSessions,
    targets: mappedTargets,
    learnerProfile,
    windowDays,
    now,
    inferencePhase4b: learnerProfile != null,
    autoProgression: isInstructionalAutoProgressionEnabled(),
    generalizationApproved: reviewQueue.some((row) => row.kind === "goal_change" && row.status === "approved"),
  });
}
