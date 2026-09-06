import { describe, expect, it } from "vitest";
import { resolveActivityDefinition } from "./activityDefinition";

describe("activityDefinition theme packs", () => {
  it("train activities never use dino assets", () => {
    const train = resolveActivityDefinition({
      domainId: "communication",
      subdomainId: "comm_request",
      level: 1,
      themeId: "train_station",
    });
    for (const opt of train.interaction.options) {
      expect(opt.image ?? "").not.toMatch(/dino_dig/);
    }
  });

  it("dino activities never use train assets", () => {
    const dino = resolveActivityDefinition({
      domainId: "communication",
      subdomainId: "comm_request",
      level: 1,
      themeId: "dino_dig",
    });
    for (const opt of dino.interaction.options) {
      expect(opt.image ?? "").not.toMatch(/train_station/);
    }
  });

  it("never emits default as a theme pack key", () => {
    const coerced = resolveActivityDefinition({
      domainId: "communication",
      subdomainId: "comm_request",
      level: 1,
      themeId: "default",
    });
    expect(coerced.interaction.prompt.toLowerCase()).toContain("train");
    expect(coerced.interaction.options.some((o) => o.image?.includes("train_station"))).toBe(true);
  });
});
