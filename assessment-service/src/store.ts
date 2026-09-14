import type { AssessmentDomainScores } from "@shared/assessmentSchema";

export type SkillAssessmentRow = {
  id: number;
  childId: number;
  domainScores: AssessmentDomainScores;
  supportLevel: number;
  recommendedComplexity: number;
  aiSummary: string | null;
  completedAt: Date;
  itemResponses?: unknown;
};

export type PublicItemBankRow = {
  itemCode: string;
  domain: string;
  itemText: string;
  status: string;
};

export type AssessmentStore = {
  nextId: number;
  assessments: SkillAssessmentRow[];
  itemBank: PublicItemBankRow[];
  getLatest(childId: number): SkillAssessmentRow | null;
  create(row: Omit<SkillAssessmentRow, "id" | "completedAt"> & { completedAt?: Date }): SkillAssessmentRow;
  updateAiSummary(childId: number, summary: string): SkillAssessmentRow | null;
  listItemBank(domain?: string): PublicItemBankRow[];
};

export function createMemoryStore(seed?: {
  itemBank?: PublicItemBankRow[];
}): AssessmentStore {
  const store: AssessmentStore = {
    nextId: 1,
    assessments: [],
    itemBank: seed?.itemBank ?? [
      {
        itemCode: "communication.demo.1",
        domain: "communication",
        itemText: "Demo item",
        status: "provisional",
      },
    ],
    getLatest(childId) {
      const rows = store.assessments.filter((a) => a.childId === childId);
      if (rows.length === 0) return null;
      return rows.reduce((a, b) => (a.id >= b.id ? a : b));
    },
    create(row) {
      const created: SkillAssessmentRow = {
        ...row,
        id: store.nextId++,
        completedAt: row.completedAt ?? new Date(),
        aiSummary: row.aiSummary ?? null,
      };
      store.assessments.push(created);
      return created;
    },
    updateAiSummary(childId, summary) {
      const latest = store.getLatest(childId);
      if (!latest) return null;
      latest.aiSummary = summary;
      return latest;
    },
    listItemBank(domain) {
      return domain ? store.itemBank.filter((r) => r.domain === domain) : [...store.itemBank];
    },
  };
  return store;
}
