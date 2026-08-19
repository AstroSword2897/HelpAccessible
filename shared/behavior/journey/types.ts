import { z } from "zod";

export const skillDomainSchema = z.enum([
  "communication",
  "self-regulation",
  "social",
  "adaptive",
  "academic",
  "motor",
]);
export type SkillDomain = z.infer<typeof skillDomainSchema>;

export const promptLevelSchema = z.enum(["full", "partial", "gesture", "independent"]);
export type PromptLevel = z.infer<typeof promptLevelSchema>;

export const familiaritySchema = z.enum(["known", "novel"]);
export type Familiarity = z.infer<typeof familiaritySchema>;

export const masteryCriteriaSchema = z.object({
  consecutiveSessions: z.number().int().positive(),
  accuracyThreshold: z.number().min(0).max(1),
  promptLevel: promptLevelSchema,
});

export type MasteryCriteria = z.infer<typeof masteryCriteriaSchema>;

/** Per-child reinforcers, triggers, and settings for personalized feedback (Part 7). */
export type LearnerProfile = {
  childId: number;
  reinforcerCategories: string[];
  regulationStrategies: string[];
  knownDifficultyContexts: string[];
  availableSettings: string[];
  highAversionTriggers: string[];
  updatedAt: Date;
};

export type SkillTarget = {
  id: number;
  childId: number;
  domain: SkillDomain;
  label: string;
  masteryCriteria: MasteryCriteria;
  maintainedSince: Date | null;
  createdAt: Date;
  archivedAt: Date | null;
};

/** Structured skill session trial data (distinct from legacy session_logs). */
export type SkillSessionLog = {
  id: number;
  childId: number;
  skillTargetId: number;
  occurredAt: Date;
  promptLevel: PromptLevel;
  responseCorrect: boolean;
  settingFamiliarity: Familiarity;
  personFamiliarity: Familiarity;
  reinforcerUsed: string | null;
  notes: string | null;
};

export type SkillPhase =
  | "acquisition"
  | "fluency"
  | "mastery"
  | "generalization"
  | "maintenance";

export type SkillState = {
  targetId: number;
  label: string;
  domain: SkillDomain;
  phase: SkillPhase;
  promptDependencyLevel: PromptLevel;
  masteryMet: boolean;
  maintainedSince: Date | null;
  consecutiveAccurateSessions: number;
  consecutivePartialSessions: number;
  accuracyLast5Sessions: number | null;
  lastSessionDate: Date | null;
  generalizationTrialCount: number;
  allKnownSettings: boolean;
  notes: string[];
  proposedPhase: SkillPhase;
  phaseIsProposal: boolean;
  displayStatus?: import("../../instructional-safety/masteryPolicy").InstructionalDisplayStatus;
};

export type SkillStateMap = Map<number, SkillState>;

export type ProgressionGate = {
  gateId: string;
  passed: boolean;
  blockedBy: string[];
  requiredFor: string;
};

export type ABAStrategy =
  | { type: "prompt_fading"; from: string; to: string; schedule: string }
  | { type: "DRA"; targetBehavior: string; reinforcerSuggestion: string }
  | { type: "DRI"; incompatibleBehavior: string; reinforcerSuggestion: string }
  | { type: "DRO"; interval: string; reinforcerSuggestion: string }
  | { type: "generalization_probe"; proposedSetting: string; proposedPartner: string }
  | { type: "preference_assessment"; rationale: string }
  | { type: "maintenance_check"; lastMasteredDate: Date };

export type NextStep = {
  stepId: string;
  label: string;
  rationale: string;
  abaStrategy: ABAStrategy;
  gatesPassed: string[];
  gatesBlocking: ProgressionGate[];
  priority: 1 | 2 | 3;
};

export type Milestone = {
  milestoneId: string;
  label: string;
  achievedAt: Date;
  domain: SkillDomain;
};

export type SkillFeedbackItem = {
  targetId: number;
  label: string;
  phase: SkillPhase;
  displayStatus?: import("../../instructional-safety/masteryPolicy").InstructionalDisplayStatus;
  phaseIsProposal?: boolean;
  progressSummary: string;
  promptingNote: string | null;
  nextStep: NextStep | null;
  gatesBlocking: ProgressionGate[];
};

export type JourneySessionStats = {
  sessionCount: number;
  independentCorrectRate: number | null;
  promptRate: number | null;
  novelSettingCount: number;
  novelPersonCount: number;
  incorrectTrialCount: number;
};

export type BehaviorFeedbackItem = {
  patternId: string;
  plainSummary: string;
  functionHypothesis: "escape" | "attention" | "tangible" | "automatic" | "unknown";
  confirmed: false;
  replacementTarget: string | null;
  reinforcerSuggestion: string | null;
};

export type PersonalizedFeedback = {
  childId: number;
  windowSummary: string;
  skillFeedback: SkillFeedbackItem[];
  behaviorFeedback: BehaviorFeedbackItem[];
  nextStepRecommendations: NextStep[];
  journeyMilestones: Milestone[];
  journeyStats?: JourneySessionStats;
};

export type LearnerJourneyResult = {
  analysis: import("../analytics/types").AnalysisResult;
  skillStateMap: SkillStateMap;
  gates: ProgressionGate[];
  feedback: PersonalizedFeedback;
  learnerProfile: LearnerProfile | null;
};
