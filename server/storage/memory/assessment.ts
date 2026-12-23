import type {
  InsertSkillAssessment,
  SkillAssessment,
  AssessmentDomainScores,
  AssessmentResponseRow,
  ShadowScoreRow,
  ItemBankRow,
} from "@shared/schema";
import { FIXED_FORM_ITEMS, FIXED_FORM_VERSION } from "@shared/assessment/fixedForm";
import type { MemoryStorage } from "../MemoryStorage";
import { isAssessmentItemCaptureEnabled } from "../../assessment/flags";

function ensureItemBank(store: MemoryStorage): void {
  const bag = store as MemoryStorage & {
    assessmentItemBank?: ItemBankRow[];
    assessmentResponses?: AssessmentResponseRow[];
    shadowScores?: ShadowScoreRow[];
    nextAssessmentResponseId?: number;
    nextShadowScoreId?: number;
    nextItemBankId?: number;
  };
  if (!bag.assessmentItemBank) {
    bag.nextItemBankId = 1;
    bag.assessmentItemBank = FIXED_FORM_ITEMS.map((it) => {
      const id = bag.nextItemBankId!++;
      return {
        id,
        itemKey: `${it.itemCode.replace(/\./g, "_")}_v${FIXED_FORM_VERSION}`,
        itemText: it.text,
        domain: it.domain,
        discriminationA: "1.0000",
        difficultyB: "0.0000",
        guessingC: "0.0000",
        status: "provisional" as const,
        calibrationRef: "uninformative-prior",
        itemCode: it.itemCode,
        version: FIXED_FORM_VERSION,
        subdomain: null,
        contentVersion: null,
        model: "rasch_pcm",
        stepThresholds: ["-0.5000", "0.5000"],
        activeFrom: new Date(),
        retiredAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
    });
  }
  if (!bag.assessmentResponses) bag.assessmentResponses = [];
  if (!bag.shadowScores) bag.shadowScores = [];
  if (!bag.nextAssessmentResponseId) bag.nextAssessmentResponseId = 1;
  if (!bag.nextShadowScoreId) bag.nextShadowScoreId = 1;
}

export async function getLatestSkillAssessment(
  store: MemoryStorage,
  childId: number,
): Promise<SkillAssessment | undefined> {
  const list = store.skillAssessments
    .filter((a) => a.childId === childId)
    .sort(
      (a, b) =>
        new Date(b.completedAt ?? 0).getTime() - new Date(a.completedAt ?? 0).getTime(),
    );
  return list[0];
}

export async function updateLatestSkillAssessmentAiSummary(
  store: MemoryStorage,
  childId: number,
  aiSummary: string,
): Promise<SkillAssessment | undefined> {
  const latest = await getLatestSkillAssessment(store, childId);
  if (!latest) return undefined;
  latest.aiSummary = aiSummary;
  return latest;
}

export type CreateSkillAssessmentArgs = InsertSkillAssessment & {
  itemResponses?: Array<{ itemCode: string; response: number }>;
};

export async function createSkillAssessment(
  store: MemoryStorage,
  assessment: CreateSkillAssessmentArgs,
): Promise<SkillAssessment> {
  ensureItemBank(store);
  const bag = store as MemoryStorage & {
    assessmentItemBank: ItemBankRow[];
    assessmentResponses: AssessmentResponseRow[];
    nextAssessmentResponseId: number;
  };

  const { itemResponses, ...row } = assessment;
  const newAssessment: SkillAssessment = {
    id: store.nextSkillAssessmentId++,
    childId: row.childId,
    domainScores: row.domainScores as AssessmentDomainScores,
    supportLevel: row.supportLevel,
    recommendedComplexity: row.recommendedComplexity ?? 1,
    freeResponseData: row.freeResponseData ?? null,
    ageMonths: row.ageMonths ?? null,
    aiSummary: row.aiSummary ?? null,
    completedAt: new Date(),
  };
  store.skillAssessments.push(newAssessment);

  if (isAssessmentItemCaptureEnabled() && itemResponses?.length) {
    for (const ir of itemResponses) {
      const bank = bag.assessmentItemBank.find(
        (b) => b.itemCode === ir.itemCode && b.retiredAt == null,
      );
      if (!bank || bank.activeFrom == null) {
        throw new Error(`Undeployed or unknown item_code: ${ir.itemCode}`);
      }
      bag.assessmentResponses.push({
        id: bag.nextAssessmentResponseId++,
        skillAssessmentId: newAssessment.id,
        itemBankId: bank.id,
        itemCode: ir.itemCode,
        itemVersion: bank.version,
        response: ir.response,
        respondedAt: new Date(),
      });
    }
  }

  return newAssessment;
}

export async function listAssessmentResponses(
  store: MemoryStorage,
  skillAssessmentId: number,
): Promise<AssessmentResponseRow[]> {
  ensureItemBank(store);
  const bag = store as MemoryStorage & { assessmentResponses: AssessmentResponseRow[] };
  return bag.assessmentResponses.filter((r) => r.skillAssessmentId === skillAssessmentId);
}

export async function insertShadowScore(
  store: MemoryStorage,
  row: Omit<ShadowScoreRow, "id" | "createdAt">,
): Promise<ShadowScoreRow> {
  ensureItemBank(store);
  const bag = store as MemoryStorage & {
    shadowScores: ShadowScoreRow[];
    nextShadowScoreId: number;
  };
  const inserted: ShadowScoreRow = {
    ...row,
    id: bag.nextShadowScoreId++,
    createdAt: new Date(),
  };
  bag.shadowScores.push(inserted);
  return inserted;
}

export async function listShadowScores(
  store: MemoryStorage,
  skillAssessmentId: number,
): Promise<ShadowScoreRow[]> {
  ensureItemBank(store);
  const bag = store as MemoryStorage & { shadowScores: ShadowScoreRow[] };
  return bag.shadowScores.filter((r) => r.skillAssessmentId === skillAssessmentId);
}

export async function listItemBankMemory(store: MemoryStorage, domain?: string): Promise<ItemBankRow[]> {
  ensureItemBank(store);
  const bag = store as MemoryStorage & { assessmentItemBank: ItemBankRow[] };
  return domain ? bag.assessmentItemBank.filter((r) => r.domain === domain) : [...bag.assessmentItemBank];
}
