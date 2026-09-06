import { and, desc, eq, isNull, sql } from "drizzle-orm";
import {
  skillAssessments,
  assessmentResponses,
  shadowScores,
  itemBank,
  type InsertSkillAssessment,
  type SkillAssessment,
  type AssessmentDomainScores,
  type AssessmentResponseRow,
  type ShadowScoreRow,
  type ItemBankRow,
} from "@shared/schema";
import { requireDatabase } from "../helpers";
import { isAssessmentItemCaptureEnabled } from "../../assessment/flags";

export async function getLatestSkillAssessment(childId: number): Promise<SkillAssessment | undefined> {
  const database = requireDatabase();
  const [latest] = await database
    .select()
    .from(skillAssessments)
    .where(eq(skillAssessments.childId, childId))
    .orderBy(desc(skillAssessments.completedAt), desc(skillAssessments.id))
    .limit(1);
  return latest;
}

export async function updateLatestSkillAssessmentAiSummary(
  childId: number,
  aiSummary: string,
): Promise<SkillAssessment | undefined> {
  const database = requireDatabase();
  const [latest] = await database
    .select({ id: skillAssessments.id })
    .from(skillAssessments)
    .where(eq(skillAssessments.childId, childId))
    .orderBy(desc(skillAssessments.completedAt), desc(skillAssessments.id))
    .limit(1);

  if (!latest) return undefined;

  const [updated] = await database
    .update(skillAssessments)
    .set({ aiSummary })
    .where(eq(skillAssessments.id, latest.id))
    .returning();

  return updated;
}

export type CreateSkillAssessmentArgs = InsertSkillAssessment & {
  itemResponses?: Array<{ itemCode: string; response: number }>;
};

export async function createSkillAssessment(
  assessment: CreateSkillAssessmentArgs,
): Promise<SkillAssessment> {
  const database = requireDatabase();
  const { itemResponses, ...row } = assessment;

  return database.transaction(async (tx) => {
    const [newAssessment] = await tx
      .insert(skillAssessments)
      .values({
        ...row,
        domainScores: row.domainScores as AssessmentDomainScores,
      })
      .returning();

    if (isAssessmentItemCaptureEnabled() && itemResponses && itemResponses.length > 0) {
      for (const ir of itemResponses) {
        const [bank] = await tx
          .select()
          .from(itemBank)
          .where(
            and(
              eq(itemBank.itemCode, ir.itemCode),
              eq(itemBank.version, 1),
              sql`${itemBank.activeFrom} IS NOT NULL`,
              isNull(itemBank.retiredAt),
            ),
          )
          .limit(1);
        // Prefer any active version (highest) if v1 filter too strict for seeds without active_from
        let resolved: ItemBankRow | undefined = bank;
        if (!resolved) {
          const rows = await tx
            .select()
            .from(itemBank)
            .where(eq(itemBank.itemCode, ir.itemCode))
            .orderBy(desc(itemBank.version));
          resolved = rows.find((r) => r.retiredAt == null && (r.activeFrom != null || r.model === "rasch_pcm"));
        }
        if (!resolved || resolved.retiredAt != null) {
          throw new Error(`Undeployed or unknown item_code: ${ir.itemCode}`);
        }
        if (resolved.activeFrom == null && resolved.status === "draft") {
          throw new Error(`Undeployed item_code: ${ir.itemCode}`);
        }
        await tx.insert(assessmentResponses).values({
          skillAssessmentId: newAssessment!.id,
          itemBankId: resolved.id,
          itemCode: ir.itemCode,
          itemVersion: resolved.version,
          response: ir.response,
        });
      }
    }

    return newAssessment!;
  });
}

export async function listAssessmentResponses(
  skillAssessmentId: number,
): Promise<AssessmentResponseRow[]> {
  const database = requireDatabase();
  return database
    .select()
    .from(assessmentResponses)
    .where(eq(assessmentResponses.skillAssessmentId, skillAssessmentId));
}

export async function insertShadowScore(
  row: Omit<ShadowScoreRow, "id" | "createdAt"> & { createdAt?: Date },
): Promise<ShadowScoreRow> {
  const database = requireDatabase();
  const [inserted] = await database
    .insert(shadowScores)
    .values({
      ...row,
      theta: row.theta != null ? String(row.theta) : null,
      standardError: row.standardError != null ? String(row.standardError) : null,
    })
    .returning();
  return inserted!;
}

export async function listShadowScores(skillAssessmentId: number): Promise<ShadowScoreRow[]> {
  const database = requireDatabase();
  return database
    .select()
    .from(shadowScores)
    .where(eq(shadowScores.skillAssessmentId, skillAssessmentId));
}

export async function resolveActiveItemBankByCode(itemCode: string): Promise<ItemBankRow | undefined> {
  const database = requireDatabase();
  const rows = await database
    .select()
    .from(itemBank)
    .where(eq(itemBank.itemCode, itemCode))
    .orderBy(desc(itemBank.version));
  return rows.find((r) => r.retiredAt == null);
}
