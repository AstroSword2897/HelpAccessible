/**
 * Item-response validation for a skill check submission. Database-free (zod and the fixed form only), so the
 * assessment-service image can use it at runtime without drizzle-orm. `shared/assessmentSchema.ts` re-exports both
 * schemas for existing callers.
 */
import { z } from "zod";
import { FIXED_FORM_ITEM_COUNT, FIXED_FORM_ITEMS } from "./fixedForm";

export const assessmentItemResponseInputSchema = z.object({
  itemCode: z.string().min(3).max(40),
  response: z.number().int().min(1).max(3),
});

const fixedFormItemCodes = new Set(FIXED_FORM_ITEMS.map((item) => item.itemCode));

/**
 * Skill check v2 merged with #317 (docs/assessment/SKILL_CHECK_V2.md): a submission holds the answered items only.
 * Items above the child's age and "Not sure" answers are left out, so missing items are allowed. Every code must be
 * one of the fixed form's and appear once, so invented or duplicated answers cannot affect the server-authoritative
 * assistance setting. Whether an area has enough answers to score is decided by the server's scoring.
 */
export const answeredAssessmentItemResponsesSchema = z
  .array(assessmentItemResponseInputSchema)
  .min(1)
  .max(FIXED_FORM_ITEM_COUNT)
  .superRefine((responses, context) => {
    const seen = new Set<string>();
    for (const [index, response] of responses.entries()) {
      if (!fixedFormItemCodes.has(response.itemCode)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Unknown assessment item code: ${response.itemCode}`,
          path: [index, "itemCode"],
        });
      }
      if (seen.has(response.itemCode)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Duplicate assessment item code: ${response.itemCode}`,
          path: [index, "itemCode"],
        });
      }
      seen.add(response.itemCode);
    }
  });
