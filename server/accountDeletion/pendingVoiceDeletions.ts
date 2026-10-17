/**
 * Deletes voice embeddings recorded for deletion (S3-4; docs/backlog/S3-4-deletion-gaps.md §2.3):
 * enrollment latents and reference latents held by voice-service. Items go in batches of at most
 * VOICE_DELETE_BATCH (voice-service accepts up to 50 of each kind per call). A confirmed batch clears its
 * records; a failed one is counted on each record and left for the next sweep. Never throws: the account
 * or the voice is already gone, and a failure here is retried, not reported to the caregiver.
 *
 * A row that never succeeds stays and is retried hourly; its age is `deletion.oldest_pending{store=
 * "voice_embeddings"}`. The alert threshold is an open owner decision (plan 6A.7, metric registry §3).
 */
import type { IStorage, VoiceEmbeddingItem } from "../storage/types";
import type { PendingDeletionOutcome } from "./pendingObjectDeletions";
import { recordDeletionStoreAck, setDeletionOldestPending } from "../observability/deletionMetrics";

export type DeleteVoiceEmbeddings = (items: VoiceEmbeddingItem[]) => Promise<void>;

export const VOICE_DELETE_BATCH = 50;
const SWEEP_BATCH = 200;
/** A stalled voice-service call must not hold the caregiver's request or the sweep. */
export const VOICE_DELETE_TIMEOUT_MS = 10_000;

function withTimeout(work: Promise<void>): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("voice embedding delete timed out")), VOICE_DELETE_TIMEOUT_MS);
  });
  return Promise.race([work, timedOut]).finally(() => clearTimeout(timer));
}

export async function deletePendingVoiceItems(
  storage: IStorage,
  deleteEmbeddings: DeleteVoiceEmbeddings,
  items: readonly VoiceEmbeddingItem[],
): Promise<PendingDeletionOutcome> {
  const outcome: PendingDeletionOutcome = { deleted: 0, failed: 0 };
  for (let start = 0; start < items.length; start += VOICE_DELETE_BATCH) {
    const batch = items.slice(start, start + VOICE_DELETE_BATCH).map(({ kind, itemId }) => ({ kind, itemId }));
    try {
      await withTimeout(deleteEmbeddings(batch));
    } catch (err) {
      outcome.failed += batch.length;
      await storage
        .recordPendingVoiceDeletionFailure(batch, err instanceof Error ? err.message : String(err))
        .catch(() => undefined);
      continue;
    }
    // Deleted. If clearing fails, the next sweep deletes again (idempotent: missing is success) and clears.
    await storage.clearPendingVoiceDeletions(batch).catch(() => undefined);
    outcome.deleted += batch.length;
  }
  recordDeletionStoreAck("voice_embeddings", "success", outcome.deleted);
  recordDeletionStoreAck("voice_embeddings", "failure", outcome.failed);
  return outcome;
}

let sweepInFlight: Promise<PendingDeletionOutcome> | null = null;

/**
 * Retries recorded voice deletions, least recently tried first. Run at startup and hourly
 * (server/index.ts). One sweep at a time: a call while one runs shares it.
 */
export function sweepPendingVoiceDeletions(
  storage: IStorage,
  deleteEmbeddings: DeleteVoiceEmbeddings,
  limit = SWEEP_BATCH,
): Promise<PendingDeletionOutcome> {
  sweepInFlight ??= storage
    .listPendingVoiceDeletions(limit)
    .then((pending) => deletePendingVoiceItems(storage, deleteEmbeddings, pending))
    .then(async (outcome) => {
      const oldest = await storage.oldestPendingDeletionRequests().catch(() => null);
      if (oldest) setDeletionOldestPending("voice_embeddings", oldest.voice);
      return outcome;
    })
    .finally(() => {
      sweepInFlight = null;
    });
  return sweepInFlight;
}
