import { describe, expect, it } from "vitest";
import { draftCanSend, draftSendSpeech, draftToMessageSegments } from "./draftToMessageSegments";

describe("draftToMessageSegments", () => {
  it("builds typed + aac_symbol child-confirmed segments", () => {
    const segments = draftToMessageSegments({ typedText: "hello", symbolIds: ["want"] });
    expect(segments).toHaveLength(2);
    expect(segments[0]).toMatchObject({
      modality: "typed",
      content: "hello",
      author: "child",
      status: "confirmed",
    });
    expect(segments[1]).toMatchObject({
      modality: "aac_symbol",
      symbolIds: ["want"],
      author: "child",
      status: "confirmed",
    });
    expect(draftCanSend({ typedText: "hello", symbolIds: ["want"] })).toBe(true);
    expect(draftSendSpeech({ typedText: "hello", symbolIds: ["want"] })).toContain("Want");
  });

  it("rejects an empty draft", () => {
    expect(draftToMessageSegments({ typedText: "  ", symbolIds: [] })).toEqual([]);
    expect(draftCanSend({ typedText: "  ", symbolIds: [] })).toBe(false);
  });
});
