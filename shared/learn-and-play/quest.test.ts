import { describe, expect, it } from "vitest";
import { buildQuestMetadata, unlockedAbilityName } from "./quest";

describe("quest metadata", () => {
  it("builds a train-station quest from CCF + theme", () => {
    const quest = buildQuestMetadata({
      domainId: "communication",
      subdomainId: "comm_request",
      plannedLevel: 3,
      helpLevel: "INDEPENDENT",
      themeId: "train_station",
    });
    expect(quest.title).toBe("Train Station Challenge");
    expect(quest.objective).toBe("Help the train load cargo!");
    expect(quest.ability).toBe("Requesting");
    expect(quest.difficulty).toBe(3);
    expect(quest.reward).toBe(5);
    expect(quest.themeEmoji).toBe("🚂");
  });

  it("maps requesting L4 unlock copy", () => {
    expect(unlockedAbilityName("comm_request", 4)).toBe("Tell Others What I Need");
  });
});
