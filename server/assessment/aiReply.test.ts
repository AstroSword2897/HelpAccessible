/**
 * V1-REQ-1 (A-16): the model's reply is checked before anyone sees it; anything unexpected is refused (null).
 */
import { describe, expect, it } from "vitest";
import { parseAiReply } from "./aiReply";

const good = { summary: "Needs support with requests.", suggestedDomainScores: { communication: 2, social: 1 }, suggestedSupportLevel: 2 };

describe("parseAiReply (A-16)", () => {
  it("accepts a well-formed reply, with or without a ```json fence", () => {
    expect(parseAiReply(JSON.stringify(good))).toEqual(good);
    expect(parseAiReply("```json\n" + JSON.stringify(good) + "\n```")).toEqual(good);
  });

  it("accepts a reply with only a summary", () => {
    expect(parseAiReply('{"summary":"s"}')).toEqual({ summary: "s" });
  });

  it.each([
    ["not JSON", "Sorry, I can't help with that."],
    ["an array", "[1,2]"],
    ["no summary", '{"suggestedSupportLevel":2}'],
    ["an empty summary", '{"summary":"   "}'],
    ["a summary over 1,200 characters", JSON.stringify({ summary: "x".repeat(1201) })],
    ["support level 7", JSON.stringify({ ...good, suggestedSupportLevel: 7 })],
    ["support level 2.5", JSON.stringify({ ...good, suggestedSupportLevel: 2.5 })],
    ["support level as text", JSON.stringify({ ...good, suggestedSupportLevel: "2" })],
    ["a domain score of 0", JSON.stringify({ ...good, suggestedDomainScores: { communication: 0 } })],
    ["a domain score of 4", JSON.stringify({ ...good, suggestedDomainScores: { social: 4 } })],
    ["an unknown domain", JSON.stringify({ ...good, suggestedDomainScores: { diagnosis: 2 } })],
    ["domain scores as a list", JSON.stringify({ ...good, suggestedDomainScores: [2, 2] })],
  ])("refuses %s", (_label, raw) => {
    expect(parseAiReply(raw)).toBeNull();
  });

  it("drops fields it does not know instead of passing them on", () => {
    expect(parseAiReply(JSON.stringify({ summary: "s", diagnosis: "x" }))).toEqual({ summary: "s" });
  });
});
