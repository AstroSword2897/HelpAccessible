/**
 * S5-3 (VERIFY-5): the Learn & Play trial outbox under the S5-1 acknowledgement rules, with routine
 * trials quarantined. Real IndexedDB semantics via fake-indexeddb, a fresh database per test.
 */
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TrialResult } from "@shared/learn-and-play";
import { deliveredIdCount, enqueueTrial, outboxCounts, replayOutbox } from "./offlineQueue";

const trial = (id: string, extra: Partial<TrialResult> = {}): TrialResult =>
  ({
    trialId: id,
    childId: 1,
    domainId: "communication",
    subdomainId: "requesting",
    plannedLevel: 1,
    selectedOptionId: "a",
    correct: true,
    startedAtMs: 0,
    firstResponseLatencyMs: 100,
    endedAtMs: 200,
    finalHelpLevel: "INDEPENDENT",
    promptStepCount: 0,
    errorCorrectionCount: 0,
    didFade: false,
    context: "game",
    themeId: "calm",
    ...extra,
  }) as TrialResult;

let answer: (body: TrialResult) => Promise<Response> | Response;
const posted: string[] = [];

beforeEach(() => {
  vi.stubGlobal("indexedDB", new IDBFactory());
  posted.length = 0;
  answer = () => new Response(null, { status: 201 });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as TrialResult;
      posted.push(body.trialId);
      return answer(body);
    }),
  );
});

afterEach(() => vi.unstubAllGlobals());

const offline = () => {
  answer = () => {
    throw new TypeError("Failed to fetch");
  };
};

describe("Learn & Play outbox (S5-3)", () => {
  it("removes a delivered trial", async () => {
    await enqueueTrial(trial("t1"));
    expect(await outboxCounts()).toEqual({ pending: 0, failed: 0, quarantined: 0 });
  });

  it("resends a trial that failed offline, then removes it", async () => {
    offline();
    await enqueueTrial(trial("t1"));
    expect((await outboxCounts()).pending).toBe(1);

    answer = () => new Response(null, { status: 201 });
    await expect(replayOutbox()).resolves.toMatchObject({ delivered: 1 });

    expect(await outboxCounts()).toEqual({ pending: 0, failed: 0, quarantined: 0 });
  });

  it.each([404, 400])("a %s goes to the failed store, counted, and isn't resent", async (status) => {
    answer = () => new Response(null, { status });
    await enqueueTrial(trial("t1"));

    expect(await outboxCounts()).toEqual({ pending: 0, failed: 1, quarantined: 0 });
    await replayOutbox();
    expect(posted).toEqual(["t1"]);
  });

  it("an expired session keeps the trials and stops the replay early", async () => {
    offline();
    await enqueueTrial(trial("t1"));
    await enqueueTrial(trial("t2"));
    posted.length = 0;
    answer = () => new Response(null, { status: 401 });

    await expect(replayOutbox()).resolves.toMatchObject({ delivered: 0, stopped: "auth" });

    expect(posted).toHaveLength(1);
    expect((await outboxCounts()).pending).toBe(2);
  });

  it("quarantines a new routine trial at enqueue and never posts it", async () => {
    await enqueueTrial(trial("r1", { routineSessionId: "routine-1" }));

    expect(posted).toEqual([]);
    expect(await outboxCounts()).toEqual({ pending: 0, failed: 0, quarantined: 1 });
  });

  it("moves routine trials already queued by an older app into quarantine on replay, never posting them", async () => {
    // A version-1 outbox, as an app before this change left it: one game trial, one routine trial.
    await new Promise<void>((resolve, reject) => {
      const open = indexedDB.open("lap_trial_outbox", 1);
      open.onupgradeneeded = () => open.result.createObjectStore("trials", { keyPath: "trialId" });
      open.onsuccess = () => {
        const tx = open.result.transaction("trials", "readwrite");
        tx.objectStore("trials").put(trial("game-1"));
        tx.objectStore("trials").put(trial("routine-1", { routineSessionId: "s1", subdomainId: "dl_chores" } as never));
        tx.oncomplete = () => {
          open.result.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error);
      };
      open.onerror = () => reject(open.error);
    });

    await replayOutbox();

    expect(posted).toEqual(["game-1"]);
    expect(await outboxCounts()).toEqual({ pending: 0, failed: 0, quarantined: 1 });
  });

  it("two concurrent replays post each trial once", async () => {
    offline();
    for (const id of ["a", "b", "c"]) await enqueueTrial(trial(id));
    posted.length = 0;
    answer = async () => {
      await new Promise((r) => setTimeout(r, 20));
      return new Response(null, { status: 201 });
    };

    await Promise.all([replayOutbox(), replayOutbox()]);

    expect([...posted].sort()).toEqual(["a", "b", "c"]);
    expect((await outboxCounts()).pending).toBe(0);
  });

  it("remembers the newest 2000 delivered ids, so a re-sent trial is a duplicate but memory stays bounded", async () => {
    vi.spyOn(Date, "now").mockImplementation(() => posted.length); // delivery order = time order
    for (let i = 0; i < 2005; i += 1) await enqueueTrial(trial(`d${i}`));

    expect(await deliveredIdCount()).toBe(2000);
    await expect(enqueueTrial(trial("d2004"))).resolves.toBe("deduped");
    await expect(enqueueTrial(trial("d0"))).resolves.toBe("accepted");
  }, 60_000);
});
