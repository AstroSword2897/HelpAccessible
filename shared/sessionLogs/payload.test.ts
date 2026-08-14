import { describe, expect, it } from "vitest";
import { payloadFromDetails, parseSessionLogPayload, sessionLogPayloadV1Schema } from "./payload";

describe("session log payload", () => {
  it("validates v1 payloads", () => {
    const parsed = sessionLogPayloadV1Schema.parse({
      v: 1,
      boardId: "feelings",
      text: "I feel happy",
      kind: "phrase",
    });
    expect(parsed.boardId).toBe("feelings");
  });

  it("parses communication details", () => {
    expect(payloadFromDetails("communication", "Feelings: I feel happy")).toEqual({
      v: 1,
      label: "Feelings",
      text: "I feel happy",
      parseStatus: "ok",
    });
  });

  it("parses prompt_response details", () => {
    expect(payloadFromDetails("prompt_response", "Where is the cup? -> on the table")).toEqual({
      v: 1,
      promptText: "Where is the cup?",
      selectedAnswer: "on the table",
      parseStatus: "ok",
    });
  });

  it("marks unknown patterns unparsed", () => {
    const p = payloadFromDetails("custom", "something odd");
    expect(p.parseStatus).toBe("unparsed");
    expect(p.rawDetails).toBe("something odd");
  });

  it("rejects invalid payloads", () => {
    expect(parseSessionLogPayload({ v: 2 })).toBeNull();
  });
});
