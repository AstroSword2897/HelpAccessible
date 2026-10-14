/** @vitest-environment node */
/** S3-3: the deletion order and its failure rules. See docs/backlog/S3-3-account-deletion.md §2. */
import { describe, expect, it, vi } from "vitest";
import { MemoryStorage } from "../storage";
import { AccountDeletionUnavailableError, deleteAccount, type AccountDeletionDeps } from "./deleteAccount";
import { sweepPendingObjectDeletions } from "./pendingObjectDeletions";

async function familyWithTwoChildren(storage: MemoryStorage) {
  const user = await storage.createUser({ email: `f-${Math.random()}@example.com`, passwordHash: "h", name: "F", role: "caregiver" });
  const mk = (name: string) =>
    storage.createChildProfile({ userId: user.id, name, avatar: "a.png", theme: "calm", complexityLevel: 1, interfaceType: "hybrid" });
  const [c1, c2] = [await mk("one"), await mk("two")];
  return { userId: user.id, childIds: [c1.id, c2.id] };
}

function recordingDeps(overrides: Partial<AccountDeletionDeps> = {}) {
  const calls: string[] = [];
  const deps: AccountDeletionDeps = {
    aacViaService: () => false,
    revokeSessions: vi.fn(async () => void calls.push("revoke")),
    voiceSampleKeys: (childId: number) => [`voice/${childId}.webm`, `voice/${childId}.wav`],
    forgetVoiceSample: vi.fn((childId: number) => void calls.push(`forget:${childId}`)),
    deleteObject: vi.fn(async (key: string) => void calls.push(`delete:${key}`)),
    ...overrides,
  };
  return { deps, calls };
}

const voiceKeys = (ids: number[]) => ids.flatMap((id) => [`voice/${id}.webm`, `voice/${id}.wav`]);

describe("deleteAccount (S3-3)", () => {
  it("deletes the rows with every object key on record, then the objects, clearing each record", async () => {
    const storage = new MemoryStorage();
    const { userId, childIds } = await familyWithTwoChildren(storage);
    const { deps, calls } = recordingDeps();
    const rows = vi.spyOn(storage, "deleteAccountData");

    await deleteAccount(storage, userId, deps);

    expect(rows).toHaveBeenCalledWith(userId, voiceKeys(childIds));
    const firstObjectDelete = (deps.deleteObject as ReturnType<typeof vi.fn>).mock.invocationCallOrder[0];
    expect(rows.mock.invocationCallOrder[0]).toBeLessThan(firstObjectDelete);
    expect(calls[0]).toBe("revoke");
    expect(calls.filter((c) => c.startsWith("delete:"))).toEqual(voiceKeys(childIds).map((k) => `delete:${k}`));
    expect(calls.filter((c) => c.startsWith("forget:"))).toEqual(childIds.map((id) => `forget:${id}`));
    expect(await storage.getUserById(userId)).toBeUndefined();
    expect(await storage.listPendingObjectDeletions(10)).toEqual([]);
  });

  it("an object that fails to delete stays on record, the deletion still succeeds, and a sweep removes it later", async () => {
    const storage = new MemoryStorage();
    const { userId, childIds } = await familyWithTwoChildren(storage);
    const stuck = `voice/${childIds[0]}.webm`;
    const { deps } = recordingDeps({
      deleteObject: vi.fn(async (key: string) => {
        if (key === stuck) throw new Error("object store down");
      }),
    });

    await expect(deleteAccount(storage, userId, deps)).resolves.toMatchObject({ objectsPending: 1 });

    expect(await storage.getUserById(userId)).toBeUndefined();
    expect(await storage.getChildProfile(childIds[0])).toBeUndefined();
    expect(await storage.listPendingObjectDeletions(10)).toEqual([
      expect.objectContaining({ objectKey: stuck, attempts: 1, lastError: "object store down" }),
    ]);

    const deleted: string[] = [];
    await expect(
      sweepPendingObjectDeletions(storage, async (key) => void deleted.push(key)),
    ).resolves.toEqual({ deleted: 1, failed: 0 });
    expect(deleted).toEqual([stuck]);
    expect(await storage.listPendingObjectDeletions(10)).toEqual([]);
  });

  it("a failure inside the row deletion records nothing and deletes no object", async () => {
    const storage = new MemoryStorage();
    const { userId } = await familyWithTwoChildren(storage);
    const { deps, calls } = recordingDeps();
    vi.spyOn(storage, "deleteAccountData").mockRejectedValueOnce(new Error("database down"));

    await expect(deleteAccount(storage, userId, deps)).rejects.toThrow("database down");

    expect(calls.filter((c) => c.startsWith("delete:"))).toEqual([]);
    expect(await storage.listPendingObjectDeletions(10)).toEqual([]);
    expect(await storage.getUserById(userId)).toBeDefined();
  });

  it("refuses, changing nothing, while aac-service also holds tablet events", async () => {
    const storage = new MemoryStorage();
    const { userId } = await familyWithTwoChildren(storage);
    const { deps, calls } = recordingDeps({ aacViaService: () => true });

    await expect(deleteAccount(storage, userId, deps)).rejects.toBeInstanceOf(AccountDeletionUnavailableError);

    expect(calls).toEqual([]);
    expect(await storage.getUserById(userId)).toBeDefined();
  });
});
