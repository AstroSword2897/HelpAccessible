/** @vitest-environment node */
/** S3-3: the deletion order and its failure rules. See docs/backlog/S3-3-account-deletion.md §2. */
import { describe, expect, it, vi } from "vitest";
import { MemoryStorage } from "../storage";
import { AccountDeletionUnavailableError, deleteAccount, type AccountDeletionDeps } from "./deleteAccount";
import { OBJECT_DELETE_TIMEOUT_MS, sweepPendingObjectDeletions } from "./pendingObjectDeletions";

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
    // S3-4 voice embeddings are covered in voiceEmbeddings.test.ts; none here.
    voiceEmbeddingItems: async () => [],
    deleteVoiceEmbeddings: async () => undefined,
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

    expect(rows).toHaveBeenCalledWith(userId, voiceKeys(childIds), { voiceItems: [] });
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

  it("an object delete that never answers is counted as failed, stays on record, and does not hold up the rest", async () => {
    vi.useFakeTimers();
    try {
      const storage = new MemoryStorage();
      const { userId, childIds } = await familyWithTwoChildren(storage);
      const hung = `voice/${childIds[0]}.webm`;
      const { deps } = recordingDeps({
        deleteObject: vi.fn((key: string) => (key === hung ? new Promise<void>(() => undefined) : Promise.resolve())),
      });

      const done = deleteAccount(storage, userId, deps);
      await vi.advanceTimersByTimeAsync(OBJECT_DELETE_TIMEOUT_MS + 1);

      await expect(done).resolves.toMatchObject({ objectsPending: 1 });
      expect(await storage.listPendingObjectDeletions(10)).toEqual([
        expect.objectContaining({ objectKey: hung, attempts: 1, lastError: expect.stringContaining("timed out") }),
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("two sweeps at once delete each recorded object once", async () => {
    const storage = new MemoryStorage();
    const { userId } = await familyWithTwoChildren(storage);
    await storage.deleteAccountData(userId, ["voice/a.webm", "voice/b.webm"]);
    const deleted: string[] = [];
    const slowDelete = async (key: string) => {
      await new Promise((r) => setTimeout(r, 5));
      deleted.push(key);
    };

    await Promise.all([sweepPendingObjectDeletions(storage, slowDelete), sweepPendingObjectDeletions(storage, slowDelete)]);

    expect(deleted.sort()).toEqual(["voice/a.webm", "voice/b.webm"]);
  });

  it("records that keep failing move to the back, so a newer record is reached", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const storage = new MemoryStorage();
      const { userId } = await familyWithTwoChildren(storage);
      vi.setSystemTime(new Date("2026-10-14T10:00:00Z"));
      await storage.deleteAccountData(userId, ["old/1", "old/2"]);
      vi.setSystemTime(new Date("2026-10-14T11:00:00Z"));
      const other = await familyWithTwoChildren(storage);
      await storage.deleteAccountData(other.userId, ["new/1"]);

      const tried: string[] = [];
      const failOld = async (key: string) => {
        tried.push(key);
        if (key.startsWith("old/")) throw new Error("gone for good");
      };
      vi.setSystemTime(new Date("2026-10-14T12:00:00Z"));
      await sweepPendingObjectDeletions(storage, failOld, 2);
      vi.setSystemTime(new Date("2026-10-14T13:00:00Z"));
      await sweepPendingObjectDeletions(storage, failOld, 2);

      expect(tried.slice(0, 2).sort()).toEqual(["old/1", "old/2"]);
      expect(tried).toContain("new/1");
      expect((await storage.listPendingObjectDeletions(10)).map((r) => r.objectKey).sort()).toEqual(["old/1", "old/2"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("revokes sessions again after the rows are gone, so a sign-in that landed in between is not left alive", async () => {
    const storage = new MemoryStorage();
    const { userId } = await familyWithTwoChildren(storage);
    const { deps, calls } = recordingDeps();
    const rows = vi.spyOn(storage, "deleteAccountData");
    const revokes = deps.revokeSessions as ReturnType<typeof vi.fn>;

    await deleteAccount(storage, userId, deps);

    expect(revokes).toHaveBeenCalledTimes(2);
    expect(revokes.mock.invocationCallOrder[0]).toBeLessThan(rows.mock.invocationCallOrder[0]);
    expect(revokes.mock.invocationCallOrder[1]).toBeGreaterThan(rows.mock.invocationCallOrder[0]);
    expect(calls.filter((c) => c === "revoke")).toHaveLength(2);
  });

  it("a failure after the rows are gone still revokes the late sessions", async () => {
    const storage = new MemoryStorage();
    const { userId } = await familyWithTwoChildren(storage);
    const { deps } = recordingDeps();
    let first = true;
    (deps.revokeSessions as ReturnType<typeof vi.fn>).mockImplementation(async () => {
      if (!first) throw new Error("session store down");
      first = false;
    });

    // The second revoke failing must not turn a finished deletion into a failed one.
    await expect(deleteAccount(storage, userId, deps)).resolves.toMatchObject({ objectsPending: 0 });
    expect(await storage.getUserById(userId)).toBeUndefined();
  });
});
