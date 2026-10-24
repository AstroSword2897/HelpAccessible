/**
 * The safety gate's context for one child, built from server state only (C-2 F2): the live operator flags,
 * the child's adaptive choice cap and the child's pilot opt-in. Callers never pass flags in; the care plan
 * never sees them.
 */
import type { ChildProfile } from "@shared/schema";
import type { InstructionalSafetyContext } from "@shared/instructional-safety";
import type { IStorage } from "./storage/types";
import { readInstructionalSafetyFlags } from "./storage/instructionalSafetyFlags";

export async function instructionalContextForChild(
  storage: Pick<IStorage, "getLatestAdaptiveStateSnapshot">,
  childProfile: Pick<ChildProfile, "id" | "complexityLevel" | "instructionalPilotOptIn">,
): Promise<InstructionalSafetyContext> {
  const snapshot = await storage.getLatestAdaptiveStateSnapshot(childProfile.id);
  return {
    childId: childProfile.id,
    flags: readInstructionalSafetyFlags(),
    choiceLimitCap: snapshot?.state.supports.choiceLimitCap ?? Math.max(1, 5 - (childProfile.complexityLevel ?? 1)),
    learnerOptIn: childProfile.instructionalPilotOptIn ?? false,
  };
}
