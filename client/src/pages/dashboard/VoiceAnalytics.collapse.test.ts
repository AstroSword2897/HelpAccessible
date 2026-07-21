import { describe, expect, it } from "vitest";
import { collapseVoiceEvents } from "./VoiceAnalytics";
import type { VoiceUsageEvent } from "@shared/schema";

function ev(
  partial: Partial<VoiceUsageEvent> & Pick<VoiceUsageEvent, "id" | "eventType">,
): VoiceUsageEvent {
  return {
    childId: 1,
    provider: "browser",
    uiActionId: null,
    latencyMs: null,
    failureCode: null,
    createdAt: new Date("2026-07-20T14:57:00Z"),
    ...partial,
  };
}

describe("collapseVoiceEvents", () => {
  it("pairs request + success and keeps the trigger source", () => {
    const rows = collapseVoiceEvents([
      ev({
        id: 2,
        eventType: "tts_succeeded",
        latencyMs: 756,
        uiActionId: "boardTileTap",
        createdAt: new Date("2026-07-20T14:57:01Z"),
      }),
      ev({
        id: 1,
        eventType: "tts_requested",
        uiActionId: "boardTileTap",
        createdAt: new Date("2026-07-20T14:57:01Z"),
      }),
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      status: "succeeded",
      source: "Board tile tap",
      latencyMs: 756,
    });
  });

  it("shows humanized failure notes", () => {
    const rows = collapseVoiceEvents([
      ev({
        id: 2,
        eventType: "tts_failed",
        latencyMs: 979,
        failureCode: "browser_tts_failed",
        uiActionId: "messageBarSpeak",
      }),
      ev({ id: 1, eventType: "tts_requested", uiActionId: "messageBarSpeak" }),
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.status).toBe("failed");
    expect(rows[0]?.source).toBe("Message bar Speak");
    expect(rows[0]?.detail).toBe("Browser speech failed");
  });
});
