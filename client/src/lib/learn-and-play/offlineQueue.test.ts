import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TrialResult } from "@shared/learn-and-play";

/**
 * Minimal IndexedDB stub sufficient for offlineQueue open/get/put/getAll.
 * Vitest jsdom does not provide a durable IDB implementation.
 */
function installMinimalIndexedDb() {
  type Row = TrialResult;
  const dbs = new Map<string, Map<string, Row>>();

  function requestOf<T>(run: (ok: (v: T) => void, fail: (e: Error) => void) => void) {
    const req: {
      result?: T;
      error: Error | null;
      onsuccess: ((ev: Event) => void) | null;
      onerror: ((ev: Event) => void) | null;
      onupgradeneeded: ((ev: Event) => void) | null;
    } = {
      error: null,
      onsuccess: null,
      onerror: null,
      onupgradeneeded: null,
    };
    queueMicrotask(() => {
      run(
        (value) => {
          req.result = value;
          req.onsuccess?.(new Event("success"));
        },
        (err) => {
          req.error = err;
          req.onerror?.(new Event("error"));
        },
      );
    });
    return req;
  }

  const indexedDB = {
    open(name: string) {
      return requestOf<IDBDatabase>((ok) => {
        const isNew = !dbs.has(name);
        if (isNew) dbs.set(name, new Map());

        const db = {
          objectStoreNames: {
            contains: (store: string) => (dbs.get(name)?.size ?? 0) > 0 || store === "trials",
          },
          createObjectStore(store: string) {
            if (!dbs.get(name)) dbs.set(name, new Map());
            void store;
            return {};
          },
          transaction(_store: string, _mode: IDBTransactionMode) {
            const rows = dbs.get(name)!;
            const tx = {
              error: null as Error | null,
              oncomplete: null as (() => void) | null,
              onerror: null as (() => void) | null,
              objectStore() {
                return {
                  get(key: string) {
                    return requestOf<Row | undefined>((resolve) => resolve(rows.get(key)));
                  },
                  put(value: Row) {
                    return requestOf<string>((resolve) => {
                      rows.set(value.trialId, value);
                      queueMicrotask(() => tx.oncomplete?.());
                      resolve(value.trialId);
                    });
                  },
                  getAll() {
                    return requestOf<Row[]>((resolve) => resolve([...rows.values()]));
                  },
                };
              },
            };
            return tx;
          },
          close() {},
        } as unknown as IDBDatabase;

        const req = {
          result: db,
          onupgradeneeded: null as ((ev: Event) => void) | null,
        };
        // Wire the outer request's onupgradeneeded before success
        queueMicrotask(() => {
          /* handled below via returned object */
        });
        ok(db);
      });
    },
  };

  // Re-implement open so onupgradeneeded fires on first open before onsuccess
  indexedDB.open = (name: string) => {
    const req: {
      result?: IDBDatabase;
      error: Error | null;
      onsuccess: ((ev: Event) => void) | null;
      onerror: ((ev: Event) => void) | null;
      onupgradeneeded: ((ev: Event) => void) | null;
    } = { error: null, onsuccess: null, onerror: null, onupgradeneeded: null };

    queueMicrotask(() => {
      const isNew = !dbs.has(name);
      if (isNew) dbs.set(name, new Map());
      const rows = dbs.get(name)!;

      const db = {
        objectStoreNames: {
          contains: (store: string) => store === "trials" && !isNew,
        },
        createObjectStore(_store: string) {
          return {};
        },
        transaction(_store: string, _mode: IDBTransactionMode) {
          const tx = {
            error: null as Error | null,
            oncomplete: null as (() => void) | null,
            onerror: null as (() => void) | null,
            objectStore() {
              return {
                get(key: string) {
                  return requestOf<Row | undefined>((resolve) => resolve(rows.get(key)));
                },
                put(value: Row) {
                  return requestOf<string>((resolve) => {
                    rows.set(value.trialId, value);
                    queueMicrotask(() => tx.oncomplete?.());
                    resolve(value.trialId);
                  });
                },
                getAll() {
                  return requestOf<Row[]>((resolve) => resolve([...rows.values()]));
                },
              };
            },
          };
          return tx;
        },
        close() {},
      } as unknown as IDBDatabase;

      req.result = db;
      if (isNew) {
        req.onupgradeneeded?.(new Event("upgradeneeded"));
      }
      req.onsuccess?.(new Event("success"));
    });

    return req;
  };

  vi.stubGlobal("indexedDB", indexedDB);
  return () => {
    dbs.clear();
    vi.unstubAllGlobals();
  };
}

function sampleTrial(trialId: string): TrialResult {
  return {
    trialId,
    childId: 1,
    domainId: "communication",
    subdomainId: "comm_request",
    plannedLevel: 2,
    selectedOptionId: "opt-a",
    correct: true,
    startedAtMs: 1,
    firstResponseLatencyMs: 10,
    endedAtMs: 20,
    finalHelpLevel: "INDEPENDENT",
    promptStepCount: 0,
    errorCorrectionCount: 0,
    didFade: false,
    context: "game",
    themeId: "train_station",
  };
}

describe("offlineQueue", () => {
  let cleanup: (() => void) | undefined;
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.resetModules();
    cleanup = installMinimalIndexedDb();
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    cleanup?.();
    vi.unstubAllGlobals();
  });

  it("enqueue posts successfully on first write", async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 201 });
    const { enqueueTrial } = await import("./offlineQueue");
    const result = await enqueueTrial(sampleTrial("trial-success-1"));
    expect(result).toBe("accepted");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/learn-and-play/trials");
  });

  it("keeps trial queued when post fails", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 500 });
    const { enqueueTrial, replayOutbox } = await import("./offlineQueue");
    await enqueueTrial(sampleTrial("trial-fail-1"));
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fetchMock.mockResolvedValue({ ok: true, status: 201 });
    const replayed = await replayOutbox();
    expect(replayed).toBe(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("replay attempts each outbox trial", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 503 });
    const { enqueueTrial, replayOutbox } = await import("./offlineQueue");
    await enqueueTrial(sampleTrial("trial-replay-a"));
    await enqueueTrial(sampleTrial("trial-replay-b"));
    fetchMock.mockClear();
    fetchMock.mockResolvedValue({ ok: true, status: 201 });
    const replayed = await replayOutbox();
    expect(replayed).toBe(2);
  });

  it("duplicate trialId does not double-enqueue", async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 201 });
    const { enqueueTrial } = await import("./offlineQueue");
    const trial = sampleTrial("trial-dedupe-1");
    expect(await enqueueTrial(trial)).toBe("accepted");
    expect(await enqueueTrial(trial)).toBe("deduped");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
