/**
 * Deletes stored objects recorded for deletion after an account deletion (S3-3;
 * docs/backlog/S3-3-account-deletion.md §2). Each success clears its record; each failure is
 * counted on the record and left for the next sweep. Never throws: the account is already gone,
 * and a failure here is retried, not reported to the caregiver.
 */
import type { IStorage } from "../storage/types";

export type DeleteObject = (key: string) => Promise<void>;
export type PendingDeletionOutcome = { deleted: number; failed: number };

const SWEEP_BATCH = 200;

export async function deletePendingObjects(
  storage: IStorage,
  deleteObject: DeleteObject,
  keys: readonly string[],
): Promise<PendingDeletionOutcome> {
  const outcome: PendingDeletionOutcome = { deleted: 0, failed: 0 };
  for (const key of keys) {
    try {
      await deleteObject(key);
    } catch (err) {
      outcome.failed += 1;
      await storage
        .recordPendingObjectDeletionFailure(key, err instanceof Error ? err.message : String(err))
        .catch(() => undefined);
      continue;
    }
    // Deleted. If clearing the record fails, the next sweep deletes again (idempotent) and clears it.
    await storage.clearPendingObjectDeletion(key).catch(() => undefined);
    outcome.deleted += 1;
  }
  return outcome;
}

/** Retries the oldest recorded deletions. Run at startup and hourly (server/index.ts). */
export async function sweepPendingObjectDeletions(
  storage: IStorage,
  deleteObject: DeleteObject,
  limit = SWEEP_BATCH,
): Promise<PendingDeletionOutcome> {
  const pending = await storage.listPendingObjectDeletions(limit);
  return deletePendingObjects(
    storage,
    deleteObject,
    pending.map((p) => p.objectKey),
  );
}
