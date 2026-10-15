/**
 * VERIFY-6: without caregiver consent the tablet creates no voice telemetry for a child, and speech
 * still plays. See docs/backlog/VERIFY-6-voice-telemetry-consent.md §5.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { enqueue } = vi.hoisted(() => ({ enqueue: vi.fn(async (event: unknown) => event) }));
vi.mock("@/lib/voiceTelemetryQueue", () => ({ getVoiceTelemetryQueue: () => ({ enqueue }) }));

import { fallbackToBrowserSpeech, speakCommunicationPhrase } from "./voiceTts";

const serverFailure = { cause: new Error("Speak failed (503)"), requestedAt: Date.now() };
const speak = vi.fn();

beforeEach(() => {
  enqueue.mockClear();
  speak.mockReset().mockImplementation((u: { onstart?: () => void; onend?: () => void }) =>
    queueMicrotask(() => {
      u.onstart?.();
      u.onend?.();
    }),
  );
  vi.stubGlobal(
    "SpeechSynthesisUtterance",
    class {
      text: string;
      onstart = null;
      onend = null;
      onerror = null;
      rate = 1;
      pitch = 1;
      constructor(text: string) {
        this.text = text;
      }
    },
  );
  Object.defineProperty(window, "speechSynthesis", { configurable: true, value: { cancel: vi.fn(), speak } });
  vi.stubGlobal("fetch", vi.fn(async () => {
    throw new TypeError("Failed to fetch");
  }));
});

afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(window, "speechSynthesis");
});

describe("voice telemetry needs caregiver consent (VERIFY-6)", () => {
  it.each([
    ["no consent stated", { childId: 4, uiActionId: "boardTileTap" }],
    ["consent explicitly false", { childId: 4, uiActionId: "boardTileTap", telemetryConsented: false }],
  ])("browser speech plays and nothing is queued: %s", async (_label, telemetry) => {
    await speakCommunicationPhrase("water please", "browser", telemetry);

    expect(speak).toHaveBeenCalledTimes(1);
    expect(enqueue).not.toHaveBeenCalled();
  });

  it("the server-voice fallback still speaks and queues nothing without consent", async () => {
    await fallbackToBrowserSpeech("water please", serverFailure, { childId: 4, uiActionId: "boardTileTap" });

    expect(speak).toHaveBeenCalledTimes(1);
    expect(enqueue).not.toHaveBeenCalled();
  });

  it("a failed server attempt queues nothing without consent", async () => {
    const onServerUnavailable = vi.fn();

    await speakCommunicationPhrase("water please", "server", { childId: 4, onServerUnavailable });

    expect(onServerUnavailable).toHaveBeenCalledTimes(1);
    expect(enqueue).not.toHaveBeenCalled();
  });

  it("with consent, the same speech is recorded", async () => {
    await speakCommunicationPhrase("water please", "browser", {
      childId: 4,
      uiActionId: "boardTileTap",
      telemetryConsented: true,
    });

    expect(enqueue.mock.calls.map(([e]) => (e as { eventType: string }).eventType)).toContain("tts_requested");
    expect(enqueue.mock.calls.every(([e]) => !("telemetryConsented" in (e as object)))).toBe(true);
  });
});
