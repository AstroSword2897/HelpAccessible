/**
 * Passage tags (RAG-2). A tag links a passage to a BLM id; only a person approves one. Tag values are checked
 * against the BLM's own id lists, so a passage can never be tied to something the BLM does not know.
 */
import { z } from "zod";
import { interventionIdSchema } from "../behavior/interventionCatalog";
import { behaviorPatternIdSchema } from "../behavior/patternTaxonomy";

export const tagKindSchema = z.enum(["intervention", "pattern", "caution", "barriers", "caregiver_tips"]);
export type TagKind = z.infer<typeof tagKindSchema>;

/** Which BLM id list a tag kind's value must belong to. Caution, barriers and tips name an intervention. */
export function isValidTag(kind: TagKind, value: string): boolean {
  return kind === "pattern" ? behaviorPatternIdSchema.safeParse(value).success : interventionIdSchema.safeParse(value).success;
}

export const chunkTagSchema = z
  .object({ kind: tagKindSchema, value: z.string().min(1) })
  .refine((t) => isValidTag(t.kind, t.value), { message: "tag value is not a BLM id for its kind" });
export type ChunkTag = z.infer<typeof chunkTagSchema>;
