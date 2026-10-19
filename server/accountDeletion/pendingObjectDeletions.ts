/**
 * Deletes stored objects recorded for deletion after an account deletion (S3-3;
 * docs/backlog/S3-3-account-deletion.md §2). Each success clears its record; each failure is
 * counted on the record and left for the next sweep. Never throws: the account is already gone,
 * and a failure here is retried, not reported to the caregiver.
 */
import type { IStorage } from "../storage/types";
import { recordDeletionStoreAck, setDeletionOldestPending } from "../observability/deletionMetrics";

export type DeleteObject = (key: string) => Promise<void>;
export type PendingDeletionOutcome = { deleted: number; failed: number };

const SWEEP_BATCH = 200;
/** A stalled object-store call must not hold the caregiver's request or the sweep. */
export const OBJECT_DELETE_TIMEOUT_MS = 10_000;

function withTimeout(work: Promise<void>, key: string): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`delete of ${key} timed out`)), OBJECT_DELETE_TIMEOUT_MS);
  });
  return Promise.race([work, timedOut]).finally(() => clearTimeout(timer));
}

export async function deletePendingObjects(
  storage: IStorage,
  deleteObject: DeleteObject,
  keys: readonly string[],
): Promise<PendingDeletionOutcome> {
  const outcome: PendingDeletionOutcome = { deleted: 0, failed: 0 };
  for (const key of keys) {
    try {
      await withTimeout(deleteObject(key), key);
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
  recordDeletionStoreAck("object_store", "success", outcome.deleted);
  recordDeletionStoreAck("object_store", "failure", outcome.failed);
  return outcome;
}

let sweepInFlight: Promise<PendingDeletionOutcome> | null = null;

/**
 * Retries recorded deletions, least recently tried first. Run at startup and hourly
 * (server/index.ts). One sweep at a time: a call while one runs shares it.
 */
export function sweepPendingObjectDeletions(
  storage: IStorage,
  deleteObject: DeleteObject,
  limit = SWEEP_BATCH,
): Promise<PendingDeletionOutcome> {
  sweepInFlight ??= storage
    .listPendingObjectDeletions(limit)
    .then((pending) => deletePendingObjects(storage, deleteObject, pending.map((p) => p.objectKey)))
    .then(async (outcome) => {
      const oldest = await storage.oldestPendingDeletionRequests().catch(() => null);
      if (oldest) setDeletionOldestPending("object_store", oldest.objects);
      return outcome;
    })
    .finally(() => {
      sweepInFlight = null;
    });
  return sweepInFlight;
}
