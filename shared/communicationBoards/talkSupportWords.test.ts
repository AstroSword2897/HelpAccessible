import { describe, expect, it } from "vitest";
import { CORE40_CATALOG } from "@shared/learn-and-play/play-comm";
import { TALK_SUPPORT_WORD_IDS, talkSupportWords } from "./talkSupportWords";

describe("Talk support words (V1-3)", () => {
  it("are the six existing Core 40 words, in Talk order, with their catalog labels", () => {
    const words = talkSupportWords();

    expect(TALK_SUPPORT_WORD_IDS).toEqual(["help", "break", "stop", "no", "more_time", "all_done"]);
    expect(words.map((w) => w.label)).toEqual(["Help", "Break", "Stop", "No", "More time", "All done"]);
    for (const word of words) {
      expect(CORE40_CATALOG.find((s) => s.id === word.id)?.label).toBe(word.label);
    }
  });

  it("maps only the support requests onto learner-support actions", () => {
    expect(Object.fromEntries(talkSupportWords().map((w) => [w.id, w.learnerSupportAction ?? null]))).toEqual({
      help: "help_requested",
      break: "break_requested",
      stop: "stop_requested",
      no: null,
      more_time: "more_time_requested",
      all_done: null,
    });
  });
});
