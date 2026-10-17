/**
 * Orchestrates account deletion (S3-3; docs/backlog/S3-3-account-deletion.md §2).
 * Order: refuse when a service holds data we can't erase; revoke sessions (safe to do first); delete
 * every row and record every stored object the account owned, in one transaction; revoke sessions
 * again (a sign-in can land between the first revoke and the commit); then delete the objects and the
 * voice embeddings (S3-4). An object that fails stays on record for the sweeper, so the deletion the caregiver asked
 * for always completes and no object is orphaned.
 */
import type { IStorage } from "../storage/types";
import { forgetVoiceSampleMemory, voiceSampleObjectKeys } from "../voiceSamples";
import { getObjectStore } from "../objectStore";
import { isAacViaService } from "../aacServiceClient";
import { getRuntimeSessionStore } from "../sessionStore";
import { logger } from "../log";
import { deletePendingObjects } from "./pendingObjectDeletions";
import { deletePendingVoiceItems } from "./pendingVoiceDeletions";
import { deleteVoiceEmbeddings, voiceEmbeddingItemsForChild } from "../voiceTtsProxy";
import type { VoiceEmbeddingItem } from "../storage/types";
import { recordDeletionDuration, recordDeletionJob } from "../observability/deletionMetrics";

/**
 * A store needed to plan the deletion could not be read (e.g. the object store holding a voice sample,
 * whose hash names the voice embeddings to delete). Raised before anything changes, so the caregiver can
 * simply try again; reading it later is impossible once the sample is deleted.
 */
export class AccountDeletionRetryableError extends Error {
  readonly code = "ACCOUNT_DELETION_RETRY";
  constructor(message: string, readonly cause?: unknown) {
    super(message);
    this.name = "AccountDeletionRetryableError";
  }
}

export class AccountDeletionUnavailableError extends Error {
  readonly code = "ACCOUNT_DELETION_UNAVAILABLE";
  constructor(reason: string) {
    super(reason);
    this.name = "AccountDeletionUnavailableError";
  }
}

export interface AccountDeletionDeps {
  aacViaService: () => boolean;
  revokeSessions: (userId: number) => Promise<void>;
  voiceSampleKeys: (childId: number) => string[];
  forgetVoiceSample: (childId: number) => void;
  deleteObject: (key: string) => Promise<void>;
  /** S3-4: the embeddings voice-service holds for a child (enrollment, sample reference). */
  voiceEmbeddingItems: (childId: number) => Promise<VoiceEmbeddingItem[]>;
  deleteVoiceEmbeddings: (items: VoiceEmbeddingItem[]) => Promise<void>;
}

export const defaultAccountDeletionDeps: AccountDeletionDeps = {
  aacViaService: isAacViaService,
  revokeSessions: (userId) => getRuntimeSessionStore().deleteSessionsForUser(userId),
  voiceSampleKeys: voiceSampleObjectKeys,
  forgetVoiceSample: forgetVoiceSampleMemory,
  deleteObject: (key) => getObjectStore().deleteObject(key),
  voiceEmbeddingItems: voiceEmbeddingItemsForChild,
  deleteVoiceEmbeddings,
};

/**
 * `objectsPending` / `voicePending`: stored objects and voice embeddings whose delete failed and are left
 * to their sweepers.
 */
export async function deleteAccount(
  storage: IStorage,
  userId: number,
  deps: AccountDeletionDeps = defaultAccountDeletionDeps,
): Promise<{ objectsPending: number; voicePending: number }> {
  // S3-4 §2.6: every request is counted, then the stage it reached; never an id.
  const started = performance.now();
  recordDeletionJob("requested");
  let rowsDeleted = false;
  try {
    const result = await runDeletion(storage, userId, deps, () => {
      rowsDeleted = true;
      recordDeletionJob("rows_deleted");
    });
    recordDeletionJob(result.objectsPending + result.voicePending > 0 ? "pending" : "complete");
    return result;
  } catch (err) {
    if (!rowsDeleted) recordDeletionJob("failed");
    throw err;
  } finally {
    recordDeletionDuration((performance.now() - started) / 1000);
  }
}

async function runDeletion(
  storage: IStorage,
  userId: number,
  deps: AccountDeletionDeps,
  onRowsDeleted: () => void,
): Promise<{ objectsPending: number; voicePending: number }> {
  if (deps.aacViaService()) {
    throw new AccountDeletionUnavailableError(
      "Account deletion is unavailable while tablet events are also stored in aac-service.",
    );
  }
  await deps.revokeSessions(userId);
  const plan = await storage.getAccountDeletionPlan(userId);
  const objectKeys = [...new Set([...plan.childIds.flatMap((id) => deps.voiceSampleKeys(id)), ...plan.blobKeys])];
  // Read before the rows go: the enrollment id lives in voice_enrollments and the sample in the object store.
  const voiceItems: VoiceEmbeddingItem[] = [];
  try {
    for (const childId of plan.childIds) voiceItems.push(...(await deps.voiceEmbeddingItems(childId)));
  } catch (err) {
    throw new AccountDeletionRetryableError(
      "We could not reach your child's stored voice recording, so nothing was deleted. Please try again in a few minutes.",
      err,
    );
  }

  await storage.deleteAccountData(userId, objectKeys, { voiceItems });
  onRowsDeleted();
  // The account is gone, so this can't fail the deletion; a session left behind is ignored anyway
  // (httpContext treats a session whose user no longer exists as signed out).
  await deps.revokeSessions(userId).catch((err) => {
    logger.warn({ event_type: "account_deletion_late_revoke_failed", err: err instanceof Error ? err.message : String(err) }, "revoking sessions after account deletion failed");
  });

  for (const childId of plan.childIds) deps.forgetVoiceSample(childId);
  const outcome = await deletePendingObjects(storage, deps.deleteObject, objectKeys);
  const voice = await deletePendingVoiceItems(storage, deps.deleteVoiceEmbeddings, voiceItems);
  return { objectsPending: outcome.failed, voicePending: voice.failed };
}
