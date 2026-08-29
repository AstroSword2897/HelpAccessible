import { describe, expect, it } from "vitest";
import { buildHelpMeSayMoreSuggestions } from "./helpMeSayMore";

describe("FUNCTIONAL_RESPONSE_REQUIRES_NO_EXPANSION", () => {
  it("uses only plan-approved responses when a support context is active", () => {
    const suggestions = buildHelpMeSayMoreSuggestions({
      segmentText: "Dog",
      activeSupportContext: "transition",
      plan: {
        approvedResponses: [
          { id: "more_time", label: "More time", priority: "primary" },
          { id: "take_dog", label: "Take dog", priority: "primary" },
          { id: "show_me", label: "Show me where", priority: "secondary" },
          { id: "help", label: "Help", priority: "secondary" },
          { id: "different_way", label: "Different way", priority: "secondary" },
        ],
      },
    });
    expect(suggestions.length).toBeLessThanOrEqual(3);
    expect(suggestions.every((s) => s.fromFunctionalSupport)).toBe(true);
    expect(suggestions.map((s) => s.text).join(" ")).not.toMatch(/I want to show you my/i);
    expect(suggestions.map((s) => s.text)).toEqual(["More time", "Take dog", "Different way"]);
  });

  it("offers phrase expansions only when no support context/plan is active", () => {
    const suggestions = buildHelpMeSayMoreSuggestions({ segmentText: "Dog" });
    expect(suggestions.length).toBeLessThanOrEqual(3);
    expect(suggestions.every((s) => !s.fromFunctionalSupport)).toBe(true);
    expect(suggestions.some((s) => /I want to show you my dog/i.test(s.text))).toBe(true);
  });
});
