/** S3-3: after deletion, this device keeps none of the app's data, and other sites' data is untouched. */
import { describe, expect, it, vi } from "vitest";
import { DEVICE_DATABASES, clearLocalAccountData } from "./clearLocalAccountData";

function memoryStorage(entries: Record<string, string>): Storage {
  const map = new Map(Object.entries(entries));
  return {
    get length() {
      return map.size;
    },
    key: (i: number) => [...map.keys()][i] ?? null,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
    clear: () => map.clear(),
  };
}

function fakeIndexedDb() {
  const deleted: string[] = [];
  const factory = {
    deleteDatabase: (name: string) => {
      deleted.push(name);
      const request = {} as IDBOpenDBRequest;
      queueMicrotask(() => request.onsuccess?.(new Event("success")));
      return request;
    },
  } as unknown as IDBFactory;
  return { factory, deleted };
}

describe("clearLocalAccountData (S3-3)", () => {
  it("removes every auxel key from local and session storage, and only those", async () => {
    const local = memoryStorage({
      auxel_tablet_event_queue_v1: "[]",
      auxel_active_child_id: "3",
      "auxel_lap_v1:3:stars": "[]",
      "auxel_active_board_v1:3": "core",
      "other-app": "keep",
    });
    const session = memoryStorage({ "auxel_lap_session:3": "x", unrelated: "keep" });

    await clearLocalAccountData({ local, session, indexedDB: fakeIndexedDb().factory });

    expect([...Array(local.length)].map((_, i) => local.key(i))).toEqual(["other-app"]);
    expect([...Array(session.length)].map((_, i) => session.key(i))).toEqual(["unrelated"]);
  });

  it("deletes the app's IndexedDB databases", async () => {
    const idb = fakeIndexedDb();

    await clearLocalAccountData({ indexedDB: idb.factory });

    expect(idb.deleted.sort()).toEqual([...DEVICE_DATABASES].sort());
  });

  it("finishes even when storage throws or a database is blocked", async () => {
    const broken = { get length(): number { throw new Error("denied"); } } as unknown as Storage;
    const blocked = {
      deleteDatabase: () => {
        const request = {} as IDBOpenDBRequest;
        queueMicrotask(() => request.onblocked?.(new Event("blocked") as IDBVersionChangeEvent));
        return request;
      },
    } as unknown as IDBFactory;

    await expect(clearLocalAccountData({ local: broken, indexedDB: blocked })).resolves.toBeUndefined();
    void vi;
  });
});
