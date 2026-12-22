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
 * A submission contains the complete fixed form exactly once. This prevents partial, duplicated, or invented
 * answers from affecting the server-authoritative assistance setting.
 */
export const completeAssessmentItemResponsesSchema = z
  .array(assessmentItemResponseInputSchema)
  .length(FIXED_FORM_ITEM_COUNT)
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

    const missing = FIXED_FORM_ITEMS.filter((item) => !seen.has(item.itemCode)).map(
      (item) => item.itemCode,
    );
    if (missing.length > 0) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Missing assessment item responses: ${missing.join(", ")}`,
      });
    }
  });
