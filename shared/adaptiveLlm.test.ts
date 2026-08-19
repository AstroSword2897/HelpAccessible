import { describe, expect, it } from "vitest";
import { assertAdvisoryOnly, adaptiveLlmAdvisorySchema } from "./adaptive/llm";

describe("adaptive LLM isolation", () => {
  it("accepts advisory-only payloads", () => {
    const advisory = adaptiveLlmAdvisorySchema.parse({
      advisoryId: "adaptive-llm-note-01",
      childId: 44,
      schemaVersion: 2,
      generatedAtMs: 1_717_000_000_000,
      suggestions: [
        {
          kind: "caregiver_note",
          content: "Prompt transitions with a single short phrase before switching screens.",
          confidence: 0.82,
        },
      ],
    });

    expect(assertAdvisoryOnly(advisory)).toEqual({
      allowed: true,
      effect: "advisory_only",
    });
  });

  it("rejects mutation-shaped keys in LLM payloads", () => {
    const parsed = adaptiveLlmAdvisorySchema.safeParse({
      advisoryId: "adaptive-llm-note-02",
      childId: 44,
      schemaVersion: 2,
      generatedAtMs: 1_717_000_000_000,
      suggestions: [],
      statePatch: {
        regulationStability: 1,
      },
    });

    expect(parsed.success).toBe(false);
  });
});
