import { describe, expect, it } from "vitest";
import { applyQuietMode } from "@shared/learn-and-play/play-comm";
import { mergeQuietModeWithAdaptive } from "./mergeQuietModeWithAdaptive";

describe("mergeQuietModeWithAdaptive", () => {
  it("never unmutes when adaptive has already muted audio", () => {
    const merged = mergeQuietModeWithAdaptive(null, {
      audioEnabled: false,
      visualFeedbackEnabled: true,
    });
    expect(merged.audioEnabled).toBe(false);
    expect(merged.nonessentialAudio).toBe("muted");
  });

  it("takes max restrictiveness: Quiet Mode mutes nonessential but keeps Talk", () => {
    const merged = mergeQuietModeWithAdaptive(applyQuietMode("b1"), {
      audioEnabled: true,
      visualFeedbackEnabled: true,
    });
    expect(merged.audioEnabled).toBe(true);
    expect(merged.nonessentialAudio).toBe("muted");
    expect(merged.visualDensity).toBe("reduced");
    expect(merged.animationsEnabled).toBe(false);
    expect(merged.talkAccess).toBe(true);
    expect(merged.composeAccess).toBe(true);
    expect(merged.moreWordsPathVisible).toBe(true);
  });

  it("never re-enables visual feedback when adaptive disabled it", () => {
    const merged = mergeQuietModeWithAdaptive(applyQuietMode("b1"), {
      audioEnabled: false,
      visualFeedbackEnabled: false,
    });
    expect(merged.visualFeedbackEnabled).toBe(false);
    expect(merged.audioEnabled).toBe(false);
    expect(merged.talkAccess).toBe(true);
    expect(merged.composeAccess).toBe(true);
  });

  it("ALL_COMMUNICATION_REMAINS_AVAILABLE: Quiet Mode keeps Talk, compose, and more words", () => {
    const merged = mergeQuietModeWithAdaptive(applyQuietMode("b1"), {
      audioEnabled: false,
      visualFeedbackEnabled: false,
    });
    expect(merged.talkAccess).toBe(true);
    expect(merged.composeAccess).toBe(true);
    expect(merged.moreWordsPathVisible).toBe(true);
  });
});
