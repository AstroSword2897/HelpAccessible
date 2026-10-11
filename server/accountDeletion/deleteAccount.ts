/**
 * Orchestrates account deletion (S3-3; docs/backlog/S3-3-account-deletion.md §2).
 * Order: refuse when a service holds data we can't erase; revoke sessions (safe to do first); delete
 * stored objects (a failure stops here, so the account and its rows stay for a retry and no blob is
 * orphaned); then delete every row in one transaction.
 */
import type { IStorage } from "../storage/types";
import { deleteVoiceSample } from "../voiceSamples";
import { getObjectStore } from "../objectStore";
import { isAacViaService } from "../aacServiceClient";
import { getRuntimeSessionStore } from "../sessionStore";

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
  deleteVoiceSample: (childId: number) => Promise<void>;
  deleteBlob: (key: string) => Promise<void>;
}

const defaultDeps: AccountDeletionDeps = {
  aacViaService: isAacViaService,
  revokeSessions: (userId) => getRuntimeSessionStore().deleteSessionsForUser(userId),
  deleteVoiceSample,
  deleteBlob: (key) => getObjectStore().deleteObject(key),
};

export async function deleteAccount(
  storage: IStorage,
  userId: number,
  deps: AccountDeletionDeps = defaultDeps,
): Promise<void> {
  if (deps.aacViaService()) {
    throw new AccountDeletionUnavailableError(
      "Account deletion is unavailable while tablet events are also stored in aac-service.",
    );
  }
  await deps.revokeSessions(userId);
  const plan = await storage.getAccountDeletionPlan(userId);
  for (const childId of plan.childIds) await deps.deleteVoiceSample(childId);
  for (const key of plan.blobKeys) await deps.deleteBlob(key);
  await storage.deleteAccountData(userId);
}
