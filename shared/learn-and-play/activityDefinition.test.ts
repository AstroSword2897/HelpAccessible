import { describe, expect, it } from "vitest";
import { resolveActivityDefinition } from "./activityDefinition";

describe("activityDefinition", () => {
  it("resolves theme-driven choice options outside the UI", () => {
    const activity = resolveActivityDefinition({
      domainId: "communication",
      subdomainId: "comm_request",
      level: 3,
      themeId: "train_station",
    });
    expect(activity.interaction.type).toBe("choice");
    expect(activity.interaction.prompt).toMatch(/train/i);
    expect(activity.interaction.options.some((o) => o.correct)).toBe(true);
    expect(activity.interaction.options).toHaveLength(3);
  });
});
