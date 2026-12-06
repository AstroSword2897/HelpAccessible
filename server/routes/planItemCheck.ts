/**
 * Packages 4-5: a request that names a care-plan item must name one of this child's items, for the same idea.
 * Returns the refusal to send, or null when the item is fine (or none is named).
 */
import type { IStorage } from "../storage/types";

export type PlanItemRefusal = { status: 403 | 422; message: string };

export async function planItemRefusal(
  storage: IStorage,
  childId: number,
  carePlanItemId: number | undefined,
  interventionId: string | undefined,
): Promise<PlanItemRefusal | null> {
  if (carePlanItemId === undefined) return null;
  const item = (await storage.listCarePlanItems(childId)).find((i) => i.id === carePlanItemId);
  if (!item) return { status: 403, message: "carePlanItemId does not belong to this child" };
  if (item.interventionId !== interventionId) return { status: 422, message: "carePlanItemId is for a different idea" };
  return null;
}
