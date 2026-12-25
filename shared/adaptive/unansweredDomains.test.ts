import { describe, expect, it } from "vitest";
import { unansweredAdaptiveDomains } from "./unansweredDomains";

// ADP-2 §3.2: the caregiver's "Not answered yet" list.
describe("unansweredAdaptiveDomains", () => {
  it("lists missing and 0 domains in questionnaire order, with their labels", () => {
    expect(unansweredAdaptiveDomains({ communication: 2, social: 0, play: 3 })).toEqual([
      { domain: "social", label: "Social" },
      { domain: "adaptive", label: "Adaptive / Self-help" },
    ]);
  });

  it("is empty when all four assessed domains have a score", () => {
    expect(unansweredAdaptiveDomains({ communication: 1, social: 2, adaptive: 3, play: 1 })).toEqual([]);
  });

  it("ignores physical and advanced, which the adaptive baseline does not use", () => {
    expect(unansweredAdaptiveDomains({ communication: 1, social: 2, adaptive: 3, play: 1, physical: 0 })).toEqual([]);
  });

  it("treats out-of-range or non-integer values as not answered", () => {
    expect(unansweredAdaptiveDomains({ communication: 4, social: 1.5, adaptive: -1, play: Number.NaN }).map((d) => d.domain))
      .toEqual(["communication", "social", "adaptive", "play"]);
  });

  it("no scores at all: every assessed domain", () => {
    expect(unansweredAdaptiveDomains(null)).toHaveLength(4);
  });
});
