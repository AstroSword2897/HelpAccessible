import { describe, expect, it } from "vitest";
import {
  PARTNER_PROMPT_BLOCKLIST,
  STATIC_PARTNER_PROMPTS,
  promptContainsBlockedLanguage,
  resolvePartnerMirrorCopy,
} from "./partnerPrompts";

describe("partnerPrompts blocklist", () => {
  it("rejects directive / speech-demand language", () => {
    expect(PARTNER_PROMPT_BLOCKLIST).toEqual([
      "ask them to say",
      "eye contact",
      "require",
      "make them",
      "prompt for speech",
    ]);
    for (const prompt of STATIC_PARTNER_PROMPTS) {
      expect(promptContainsBlockedLanguage(prompt), prompt).toBe(false);
    }
  });

  it("flags each blocked phrase", () => {
    expect(promptContainsBlockedLanguage("Please ask them to say it again")).toBe(true);
    expect(promptContainsBlockedLanguage("Hold eye contact")).toBe(true);
    expect(promptContainsBlockedLanguage("Require a full sentence")).toBe(true);
    expect(promptContainsBlockedLanguage("Make them request a break")).toBe(true);
    expect(promptContainsBlockedLanguage("Prompt for speech before helping")).toBe(true);
    expect(promptContainsBlockedLanguage("Wait without adding words.")).toBe(false);
  });
});

describe("PLAN_DRIVES_PARTNER_RESPONSE", () => {
  const plan = {
    context: "transition",
    approvedResponses: [
      { id: "quiet", partnerResponse: "Give space and lower the volume." },
      { id: "help", partnerResponse: "Stay nearby and wait." },
    ],
  };

  it("shows only the plan partnerResponse for an approved selection", () => {
    const copy = resolvePartnerMirrorCopy({ responseId: "quiet", contextId: "transition" }, [plan]);
    expect(copy).toEqual({ kind: "plan", text: "Give space and lower the volume." });
    expect(copy.kind === "plan" ? copy.text : "").not.toMatch(/break the cycle|extinction|compliance/i);
  });

  it("does not invent an intervention when no plan matches", () => {
    const copy = resolvePartnerMirrorCopy({ responseId: "quiet" }, []);
    expect(copy.kind).toBe("idle");
    if (copy.kind === "idle") {
      expect(copy.prompts).toEqual(STATIC_PARTNER_PROMPTS);
    }
  });

  it("does not fall back to idle prompts when a plan match exists", () => {
    const copy = resolvePartnerMirrorCopy({ responseId: "help", contextId: "transition" }, [plan]);
    expect(copy.kind).toBe("plan");
    if (copy.kind === "plan") {
      expect(STATIC_PARTNER_PROMPTS.includes(copy.text as (typeof STATIC_PARTNER_PROMPTS)[number])).toBe(
        false,
      );
    }
  });
});
