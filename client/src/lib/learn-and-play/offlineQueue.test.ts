import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IDBFactory } from "fake-indexeddb";
import type { TrialResult } from "@shared/learn-and-play";

/** Real IndexedDB semantics (fake-indexeddb), a fresh database per test (S5-3). */
function installMinimalIndexedDb() {
  vi.stubGlobal("indexedDB", new IDBFactory());
  return () => vi.unstubAllGlobals();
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
    expect(replayed.delivered).toBe(1);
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
    expect(replayed.delivered).toBe(2);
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
