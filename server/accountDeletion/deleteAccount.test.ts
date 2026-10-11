/** @vitest-environment node */
/** S3-3: the deletion order and its failure rules. See docs/backlog/S3-3-account-deletion.md §2. */
import { describe, expect, it, vi } from "vitest";
import { MemoryStorage } from "../storage";
import { AccountDeletionUnavailableError, deleteAccount, type AccountDeletionDeps } from "./deleteAccount";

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
    deleteVoiceSample: vi.fn(async (id: number) => void calls.push(`sample:${id}`)),
    deleteBlob: vi.fn(async (key: string) => void calls.push(`blob:${key}`)),
    ...overrides,
  };
  return { deps, calls };
}

describe("deleteAccount (S3-3)", () => {
  it("revokes sessions, deletes each child's sample, then the rows", async () => {
    const storage = new MemoryStorage();
    const { userId, childIds } = await familyWithTwoChildren(storage);
    const { deps, calls } = recordingDeps();
    const rows = vi.spyOn(storage, "deleteAccountData");

    await deleteAccount(storage, userId, deps);

    expect(calls).toEqual(["revoke", ...childIds.map((id) => `sample:${id}`)]);
    expect(rows).toHaveBeenCalledWith(userId);
    expect(rows.mock.invocationCallOrder[0]).toBeGreaterThan(
      (deps.deleteVoiceSample as ReturnType<typeof vi.fn>).mock.invocationCallOrder.at(-1)!,
    );
    expect(await storage.getUserById(userId)).toBeUndefined();
  });

  it("a failed object delete stops before any row is deleted, so a retry can finish", async () => {
    const storage = new MemoryStorage();
    const { userId, childIds } = await familyWithTwoChildren(storage);
    const { deps } = recordingDeps({ deleteVoiceSample: vi.fn(async () => { throw new Error("object store down"); }) });

    await expect(deleteAccount(storage, userId, deps)).rejects.toThrow("object store down");

    expect(await storage.getUserById(userId)).toBeDefined();
    expect(await storage.getChildProfile(childIds[0])).toBeDefined();
    await deleteAccount(storage, userId, recordingDeps().deps);
    expect(await storage.getUserById(userId)).toBeUndefined();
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
