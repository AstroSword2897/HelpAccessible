/** @vitest-environment node */
/** S3-4 §2.3: account deletion removes the children's voice embeddings from voice-service. */
import { describe, expect, it, vi } from "vitest";
import { MemoryStorage } from "../storage";
import type { VoiceEmbeddingItem } from "../storage/types";
import { AccountDeletionRetryableError, deleteAccount, type AccountDeletionDeps } from "./deleteAccount";
import { sweepPendingVoiceDeletions } from "./pendingVoiceDeletions";

const hex = (c: string) => c.repeat(64);

async function family(storage: MemoryStorage) {
  const user = await storage.createUser({ email: `v-${Math.random()}@example.com`, passwordHash: "h", name: "V", role: "caregiver" });
  const child = await storage.createChildProfile({ userId: user.id, name: "kid", avatar: "a.png", theme: "calm", complexityLevel: 1, interfaceType: "hybrid" });
  return { userId: user.id, childId: child.id };
}

function deps(overrides: Partial<AccountDeletionDeps> = {}): AccountDeletionDeps {
  return {
    aacViaService: () => false,
    revokeSessions: async () => undefined,
    voiceSampleKeys: () => [],
    forgetVoiceSample: () => undefined,
    deleteObject: async () => undefined,
    voiceEmbeddingItems: async () => [
      { kind: "enrollment", itemId: hex("a") },
      { kind: "reference", itemId: hex("b") },
    ],
    deleteVoiceEmbeddings: vi.fn(async () => undefined),
    ...overrides,
  };
}

describe("account deletion and voice embeddings (S3-4)", () => {
  it("asks voice-service to delete each child's enrollment and reference latents after the rows are gone", async () => {
    const storage = new MemoryStorage();
    const { userId, childId } = await family(storage);
    const seen: number[] = [];
    const d = deps({
      voiceEmbeddingItems: async (id) => {
        seen.push(id);
        return [{ kind: "enrollment", itemId: hex("a") }, { kind: "reference", itemId: hex("b") }];
      },
    });
    const rows = vi.spyOn(storage, "deleteAccountData");

    await expect(deleteAccount(storage, userId, d)).resolves.toMatchObject({ voicePending: 0 });

    expect(seen).toEqual([childId]);
    const call = (d.deleteVoiceEmbeddings as ReturnType<typeof vi.fn>).mock;
    expect(call.calls[0][0]).toEqual([
      { kind: "enrollment", itemId: hex("a") },
      { kind: "reference", itemId: hex("b") },
    ]);
    expect(rows.mock.invocationCallOrder[0]).toBeLessThan(call.invocationCallOrder[0]);
    expect(await storage.listPendingVoiceDeletions(10)).toEqual([]);
  });

  it("when voice-service fails, the deletion still completes and the items stay on record until a sweep succeeds", async () => {
    const storage = new MemoryStorage();
    const { userId } = await family(storage);
    const d = deps({ deleteVoiceEmbeddings: vi.fn(async () => Promise.reject(new Error("voice down"))) });

    await expect(deleteAccount(storage, userId, d)).resolves.toMatchObject({ voicePending: 2 });

    expect(await storage.getUserById(userId)).toBeUndefined();
    const pending = await storage.listPendingVoiceDeletions(10);
    expect(pending.map(({ kind, itemId, attempts, lastError }) => ({ kind, itemId, attempts, lastError }))).toEqual([
      { kind: "enrollment", itemId: hex("a"), attempts: 1, lastError: "voice down" },
      { kind: "reference", itemId: hex("b"), attempts: 1, lastError: "voice down" },
    ]);

    const sent: VoiceEmbeddingItem[][] = [];
    await expect(sweepPendingVoiceDeletions(storage, async (items) => void sent.push(items))).resolves.toEqual({ deleted: 2, failed: 0 });
    expect(sent).toHaveLength(1);
    expect(await storage.listPendingVoiceDeletions(10)).toEqual([]);
  });

  it("records nothing and calls nothing when the children have no embeddings", async () => {
    const storage = new MemoryStorage();
    const { userId } = await family(storage);
    const d = deps({ voiceEmbeddingItems: async () => [] });

    await deleteAccount(storage, userId, d);

    expect(d.deleteVoiceEmbeddings).not.toHaveBeenCalled();
    expect(await storage.listPendingVoiceDeletions(10)).toEqual([]);
  });

  it("when a voice sample cannot be read, it stops before changing anything and says the caregiver can retry (PR #246 review)", async () => {
    const storage = new MemoryStorage();
    const { userId } = await family(storage);
    const rows = vi.spyOn(storage, "deleteAccountData");
    const d = deps({ voiceEmbeddingItems: async () => Promise.reject(new Error("object store timeout")) });

    const attempt = deleteAccount(storage, userId, d);

    await expect(attempt).rejects.toBeInstanceOf(AccountDeletionRetryableError);
    await expect(attempt).rejects.toThrow(/nothing was deleted/i);
    expect(rows).not.toHaveBeenCalled();
    expect(await storage.getUserById(userId)).toBeDefined();
    expect(d.deleteVoiceEmbeddings).not.toHaveBeenCalled();
  });

  it("a failure inside the row deletion records no voice item and calls nothing", async () => {
    const storage = new MemoryStorage();
    const { userId } = await family(storage);
    const d = deps();
    vi.spyOn(storage, "deleteAccountData").mockRejectedValueOnce(new Error("database down"));

    await expect(deleteAccount(storage, userId, d)).rejects.toThrow("database down");

    expect(d.deleteVoiceEmbeddings).not.toHaveBeenCalled();
    expect(await storage.listPendingVoiceDeletions(10)).toEqual([]);
  });
});
