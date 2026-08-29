import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  clearDraft,
  draftHasContent,
  draftKey,
  emptyDraft,
  flushDraftSave,
  loadDraft,
  PLAY_COMM_DRAFT_DB,
  PLAY_COMM_DRAFT_DEBOUNCE_MS,
  PLAY_COMM_DRAFT_STORE,
  resetDraftStoreForTests,
  saveDraftNow,
  scheduleSaveDraft,
} from "./draftStore";

/**
 * Reads straight from IndexedDB so the in-memory fallback cannot mask a miss.
 * Opens at the same version the store uses and creates the store when absent,
 * so this probe never blocks a concurrent upgrade.
 */
function readFromIndexedDb(key: string): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(PLAY_COMM_DRAFT_DB, 1);
    open.onupgradeneeded = () => {
      const db = open.result;
      if (!db.objectStoreNames.contains(PLAY_COMM_DRAFT_STORE)) {
        db.createObjectStore(PLAY_COMM_DRAFT_STORE, { keyPath: "key" });
      }
    };
    open.onsuccess = () => {
      const db = open.result;
      const req = db
        .transaction(PLAY_COMM_DRAFT_STORE, "readonly")
        .objectStore(PLAY_COMM_DRAFT_STORE)
        .get(key);
      req.onsuccess = () => {
        db.close();
        resolve(req.result);
      };
      req.onerror = () => {
        db.close();
        reject(req.error);
      };
    };
    open.onerror = () => reject(open.error);
  });
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("draftStore (real IndexedDB)", () => {
  beforeEach(() => {
    resetDraftStoreForTests();
  });

  afterEach(async () => {
    for (const [childId, sessionId] of [
      ["1", "s1"],
      ["2", "s2"],
      ["3", "s3"],
    ]) {
      await clearDraft(childId!, sessionId!);
    }
    resetDraftStoreForTests();
  });

  it("runs against a real IndexedDB implementation, not the memory fallback", () => {
    expect(typeof indexedDB).not.toBe("undefined");
  });

  it("builds draft:{childId}:{sessionId} keys", () => {
    expect(draftKey("12", "99")).toBe("draft:12:99");
  });

  it("persists to IndexedDB and survives a cache drop (reload simulation)", async () => {
    await saveDraftNow({ ...emptyDraft("1", "s1"), typedText: "hello", symbolIds: ["help"] });
    resetDraftStoreForTests(); // drop in-memory cache — only IndexedDB can answer now

    const stored = (await readFromIndexedDb("draft:1:s1")) as { typedText: string } | undefined;
    expect(stored?.typedText).toBe("hello");

    const loaded = await loadDraft("1", "s1");
    expect(loaded?.typedText).toBe("hello");
    expect(loaded?.symbolIds).toEqual(["help"]);
    expect(draftHasContent(loaded)).toBe(true);
  });

  it("debounces writes and persists only the latest value", async () => {
    expect(PLAY_COMM_DRAFT_DEBOUNCE_MS).toBe(250);

    const base = emptyDraft("2", "s2");
    scheduleSaveDraft({ ...base, typedText: "h" }, 120);
    scheduleSaveDraft({ ...base, typedText: "he" }, 120);
    scheduleSaveDraft({ ...base, typedText: "hello" }, 120);

    await wait(40);
    expect(await readFromIndexedDb("draft:2:s2")).toBeUndefined();

    await wait(200);
    const stored = (await readFromIndexedDb("draft:2:s2")) as { typedText: string } | undefined;
    expect(stored?.typedText).toBe("hello");
  });

  it("flushDraftSave writes a pending debounced draft immediately", async () => {
    scheduleSaveDraft({ ...emptyDraft("2", "s2"), typedText: "flushed" }, 10_000);
    expect(await readFromIndexedDb("draft:2:s2")).toBeUndefined();

    await flushDraftSave("2", "s2");
    const stored = (await readFromIndexedDb("draft:2:s2")) as { typedText: string } | undefined;
    expect(stored?.typedText).toBe("flushed");
  });

  it("clears from IndexedDB on explicit clear (successful send or discard)", async () => {
    await saveDraftNow({ ...emptyDraft("3", "s3"), typedText: "bye", symbolIds: ["stop"] });
    expect(await readFromIndexedDb("draft:3:s3")).toBeTruthy();

    await clearDraft("3", "s3");
    resetDraftStoreForTests();

    expect(await readFromIndexedDb("draft:3:s3")).toBeUndefined();
    expect(await loadDraft("3", "s3")).toBeNull();
  });

  it("does not leak drafts across children", async () => {
    await saveDraftNow({ ...emptyDraft("1", "s1"), typedText: "only-child-1" });
    resetDraftStoreForTests();
    expect(await loadDraft("2", "s1")).toBeNull();
    const loaded = await loadDraft("1", "s1");
    expect(loaded?.typedText).toBe("only-child-1");
  });
});
