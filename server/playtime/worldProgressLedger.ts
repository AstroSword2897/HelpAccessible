import { storage } from "../storage";

/**
 * The one place a child's world progression is allowed to be written.
 *
 * Exactly two scalar parameters — a child and a catalog item id — so a future refactor cannot
 * thread a TrialResult, a correctness flag, a help level or a score through here. What earns an
 * item is decided by shared/learn-and-play/worldProgression.ts from the *identity* of the
 * interaction alone; by the time we reach this function the earning decision is already made.
 * See worldProgressLedger.isolation.test.ts, which asserts this exact signature.
 *
 * Unlike recordWorldActivityCompletion this does NOT swallow errors: progression is the thing
 * the child is here for, and a silently dropped find would show up as a collectible that
 * vanished. The caller surfaces the failure so the child can simply try again.
 */
export async function recordProgressionEarned(childId: number, itemId: string): Promise<boolean> {
  return storage.recordWorldProgressIfNew(childId, itemId);
}
