import { describe, expect, it } from "vitest";
import {
  COMPLEXITY_LEVELS,
  HELP_BASE_STARS,
  HELP_ENERGY_PERCENT,
  HELP_LEVELS,
  HELP_TO_ORDINAL,
  LEVEL_TO_RANK,
  baseStarsForHelp,
  energyPercentForHelp,
  helpForOrdinal,
  promptOrdinalForHelp,
  rankLabelForLevel,
  stepDownHelp,
} from "./mapping";

describe("learn-and-play mapping", () => {
  it("maps every complexity level to a rank", () => {
    for (const level of COMPLEXITY_LEVELS) {
      expect(rankLabelForLevel(level)).toBe(LEVEL_TO_RANK[level]);
    }
  });

  it("maps every help level to energy and base stars", () => {
    for (const help of HELP_LEVELS) {
      expect(energyPercentForHelp(help)).toBe(HELP_ENERGY_PERCENT[help]);
      expect(baseStarsForHelp(help)).toBe(HELP_BASE_STARS[help]);
    }
  });

  it("steps down Independent → Physical in four steps", () => {
    let help = stepDownHelp("INDEPENDENT");
    expect(help).toBe("VISUAL");
    help = stepDownHelp(help);
    expect(help).toBe("VERBAL");
    help = stepDownHelp(help);
    expect(help).toBe("MODEL");
    help = stepDownHelp(help);
    expect(help).toBe("PHYSICAL");
    expect(stepDownHelp("PHYSICAL")).toBe("PHYSICAL");
  });

  it("round-trips prompt ordinals 0–4", () => {
    for (const help of HELP_LEVELS) {
      const ordinal = promptOrdinalForHelp(help);
      expect(ordinal).toBe(HELP_TO_ORDINAL[help]);
      expect(helpForOrdinal(ordinal)).toBe(help);
    }
  });
});
