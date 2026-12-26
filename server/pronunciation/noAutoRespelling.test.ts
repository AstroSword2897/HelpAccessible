import { describe, expect, it } from "vitest";
import { AAC_BOARD_CATALOG } from "@shared/communicationBoards/catalog";
import { prepareSpeakableTextAsync } from "@shared/pronunciation/prepareSpeakableText";
import { g2pWord } from "./g2p";

// V1-7: automatic respelling (g2p) flags a word for caregiver review but never changes what is spoken.

const prepare = (text: string, overrides: Record<string, string> = {}) =>
  prepareSpeakableTextAsync(text, { overrides, g2p: g2pWord });

describe("V1-7 automatic respelling never changes the spoken text", () => {
  it.each([
    ["I feel anxious", "anxious"],
    ["I feel excited", "excited"],
    ["My stomach", "stomach"],
    ["I need suction", "suction"],
    ["Medication", "medication"],
    ["Advance directive", "directive"],
  ])("speaks %j unchanged and still flags %j for review", async (phrase, flagged) => {
    const result = await prepare(phrase);

    expect(result.speakable).toBe(phrase);
    expect(result.g2pTokens).toContain(flagged);
  });

  it("still applies a saved fix to a long word", async () => {
    const result = await prepare("Give me epinephrine", { epinephrine: "eh pi nef rin" });

    expect(result.speakable).toBe("Give me eh pi nef rin");
    expect(result.g2pTokens).toEqual([]);
  });

  it("still spells acronyms letter by letter", async () => {
    expect((await prepare("Turn on the TV please")).speakable).toBe("Turn on the T V please");
    expect((await prepare("Take me to the ICU")).speakable).toBe("Take me to the I C U");
  });

  it("speaks every tile on every board unchanged except known acronyms", async () => {
    const changed: string[] = [];
    let checked = 0;
    for (const board of AAC_BOARD_CATALOG) {
      for (const tile of board.hotspots ?? []) {
        if (typeof tile.speak !== "string") continue;
        checked += 1;
        const { speakable } = await prepare(tile.speak);
        if (speakable !== tile.speak) changed.push(`${tile.speak} => ${speakable}`);
      }
    }

    expect(checked).toBeGreaterThan(150);
    expect(changed.every((line) => / T V /.test(line))).toBe(true);
    expect(changed).toHaveLength(2);
  });
});
