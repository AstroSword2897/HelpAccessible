import { storage } from "../storage";

/**
 * The one place a child's world progression is allowed to be written.
 *
 * Exactly two scalar parameters — a child and a catalog item id — so a future refactor cannot
 * thread a TrialResult, a correctness flag, a help level or a score through here. What earns an
 * item is named by shared/learn-and-play/worldProgression.ts from the *identity* of the
 * interaction alone. The device decides it has earned an item and reports the id; the server can't
 * see the interaction, so it checks only that the item exists (and, at the route, that its
 * location is playable). Acceptable because collectibles are cosmetic and decide nothing.
 * worldProgressLedger.test.ts asserts this exact signature.
 *
 * Unlike recordWorldActivityCompletion this does NOT swallow errors: progression is the thing
 * the child is here for, and a silently dropped find would show up as a collectible that
 * vanished. The route answers with an error, and the tablet (useRecordProgress) retries temporary
 * failures; earning twice is a no-op, so a retry never duplicates a find.
 */
export async function recordProgressionEarned(childId: number, itemId: string): Promise<boolean> {
  return storage.recordWorldProgressIfNew(childId, itemId);
}
