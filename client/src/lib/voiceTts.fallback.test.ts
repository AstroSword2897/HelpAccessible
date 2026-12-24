import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VOICE_TELEMETRY_MAX_LATENCY_MS } from "@shared/routes";

const { enqueue } = vi.hoisted(() => ({ enqueue: vi.fn(async (event: unknown) => event) }));
vi.mock("@/lib/voiceTelemetryQueue", () => ({ getVoiceTelemetryQueue: () => ({ enqueue }) }));

import { fallbackToBrowserSpeech, speakCommunicationPhrase } from "./voiceTts";

type Utterance = {
  text: string;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
};

const T0 = Date.parse("2026-10-06T12:00:00.000Z");
// These tests are about what gets recorded, so the caregiver has consented (VERIFY-6).
const telemetry = { childId: 4, uiActionId: "boardTileTap", telemetryConsented: true };
const serverFailure = { cause: new Error("Speak failed (503)"), requestedAt: T0 };

/** speechSynthesis whose speak() runs `script` on the utterance, as a real engine would fire events. */
function installSpeech(script: (u: Utterance) => void) {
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
  Object.defineProperty(window, "speechSynthesis", {
    configurable: true,
    value: { cancel: vi.fn(), speak: vi.fn((u: Utterance) => queueMicrotask(() => script(u))) },
  });
}

const recorded = () => enqueue.mock.calls.map(([event]) => event as Record<string, unknown>);

beforeEach(() => {
  enqueue.mockClear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0 + 1500);
  // Speakable prep is offline too in this scenario; voiceTts falls back to local prep.
  vi.stubGlobal("fetch", vi.fn(async () => {
    throw new TypeError("Failed to fetch");
  }));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(window, "speechSynthesis");
});

describe("fallbackToBrowserSpeech", () => {
  it("records one fallback_used from the browser with the server failure code and how long the child waited", async () => {
    installSpeech((u) => {
      u.onstart?.();
      u.onend?.();
    });

    await fallbackToBrowserSpeech("water please", serverFailure, telemetry);

    expect(recorded()).toEqual([
      {
        eventType: "fallback_used",
        provider: "browser",
        latencyMs: 1500,
        failureCode: "speak_failed",
        childId: 4,
        uiActionId: "boardTileTap",
      },
    ]);
  });

  it("records fallback_used when the engine ends a short phrase without firing onstart", async () => {
    installSpeech((u) => u.onend?.());

    await fallbackToBrowserSpeech("hi", serverFailure, telemetry);

    expect(recorded().map((e) => e.eventType)).toEqual(["fallback_used"]);
  });

  it("records only tts_failed when browser speech errors before it starts, and resolves", async () => {
    vi.useRealTimers();
    vi.spyOn(Date, "now").mockReturnValue(T0 + 1500);
    installSpeech((u) => u.onerror?.());

    await expect(fallbackToBrowserSpeech("water please", serverFailure, telemetry)).resolves.toBeUndefined();
    // Past the 80 ms short-phrase timer, which must not report a start after the error.
    await new Promise((resolve) => setTimeout(resolve, 120));

    expect(recorded()).toEqual([
      {
        eventType: "tts_failed",
        provider: "browser",
        latencyMs: 1500,
        failureCode: "browser_tts_failed",
        childId: 4,
        uiActionId: "boardTileTap",
      },
    ]);
  });

  it("records tts_failed when the device has no browser speech", async () => {
    await fallbackToBrowserSpeech("water please", serverFailure, telemetry);

    expect(recorded().map((e) => e.eventType)).toEqual(["tts_failed"]);
  });

  it("caps latencyMs at the schema bound so a very slow failure is still recorded", async () => {
    installSpeech((u) => u.onend?.());

    await fallbackToBrowserSpeech("water please", { ...serverFailure, requestedAt: T0 - 10 * 60 * 1000 }, telemetry);

    expect(recorded()[0]).toMatchObject({ eventType: "fallback_used", latencyMs: VOICE_TELEMETRY_MAX_LATENCY_MS });
  });
});

describe("speakCommunicationPhrase server failure", () => {
  it("hands onServerUnavailable the cause and when the phrase was requested", async () => {
    const onServerUnavailable = vi.fn();

    await speakCommunicationPhrase("water please", "server", { ...telemetry, onServerUnavailable });

    expect(onServerUnavailable).toHaveBeenCalledTimes(1);
    const [failure] = onServerUnavailable.mock.calls[0];
    expect(failure.cause).toBeInstanceOf(TypeError);
    expect(failure.requestedAt).toBe(T0 + 1500);
    expect(recorded().map((e) => [e.eventType, e.provider])).toEqual([
      ["tts_requested", "server"],
      ["tts_failed", "server"],
    ]);
  });
});

describe("fallbackToBrowserSpeech counts only speech that happened (PR 189 review)", () => {
  it("records only tts_failed when the 80 ms timer passes but speech errors without ever starting", async () => {
    vi.useRealTimers();
    vi.spyOn(Date, "now").mockReturnValue(T0 + 1500);
    // No onstart: past the 80 ms short-phrase timer, then the engine errors.
    installSpeech((u) => {
      setTimeout(() => u.onerror?.(), 150);
    });

    await fallbackToBrowserSpeech("water please", serverFailure, telemetry);

    expect(recorded().map((e) => e.eventType)).toEqual(["tts_failed"]);
  });
});

describe("fallbackToBrowserSpeech text (V1-7)", () => {
  it("speaks a tile phrase exactly as the server prepared it, so a fixed server answer reaches the device voice", async () => {
    const spoken: string[] = [];
    installSpeech((u) => {
      spoken.push(u.text);
      u.onstart?.();
      u.onend?.();
    });
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ speakable: "I feel anxious", g2pTokens: ["anxious"] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await fallbackToBrowserSpeech("I feel anxious", serverFailure, telemetry);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(spoken).toEqual(["I feel anxious"]);
  });
});
