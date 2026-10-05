import { readFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { describe, expect, it } from "vitest";
import { ENVIRONMENT_HOTSPOTS, hotspotsForLocation, pickVariant } from "./environmentActivity";
import { LAP_THEME_IDS } from "./themeRegistry";

const here = dirname(fileURLToPath(import.meta.url));

describe("environment activity isolation from theme/behavioral data", () => {
  it("source has no behavioral/clinical references", () => {
    const src = readFileSync(join(here, "environmentActivity.ts"), "utf8");
    expect(src).not.toMatch(/createBehaviorEvent|behavior_events|patternIds|behaviorDataRevision/);
    expect(src).not.toMatch(/finalHelpLevel|correct:\s*trial\./);
  });

  it("hotspotsForLocation is a pure lookup with a single required parameter", () => {
    expect(hotspotsForLocation.length).toBe(1);
  });

  it("pickVariant is pure and deterministic — same inputs, same variant", () => {
    const hotspot = ENVIRONMENT_HOTSPOTS.train_station[0];
    expect(pickVariant(hotspot, 0)).toBe(pickVariant(hotspot, 0));
    expect(pickVariant(hotspot, 4)).toBe(pickVariant(hotspot, 4));
  });
});

describe("environment hotspot catalog shape", () => {
  it("has hotspots defined for every theme id", () => {
    for (const id of LAP_THEME_IDS) {
      expect(ENVIRONMENT_HOTSPOTS[id].length).toBeGreaterThan(0);
    }
  });

  it("every hotspot's locationId matches the catalog key it lives under", () => {
    for (const id of LAP_THEME_IDS) {
      for (const hotspot of ENVIRONMENT_HOTSPOTS[id]) {
        expect(hotspot.locationId).toBe(id);
      }
    }
  });

  it("hotspot ids are unique within each location", () => {
    for (const id of LAP_THEME_IDS) {
      const ids = ENVIRONMENT_HOTSPOTS[id].map((h) => h.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it("every hotspot offers more than one variant so a return visit is not identical", () => {
    for (const id of LAP_THEME_IDS) {
      for (const hotspot of ENVIRONMENT_HOTSPOTS[id]) {
        expect(hotspot.variants.length).toBeGreaterThan(1);
      }
    }
  });

  it("every variant of a hotspot keeps that hotspot's interaction kind", () => {
    for (const id of LAP_THEME_IDS) {
      for (const hotspot of ENVIRONMENT_HOTSPOTS[id]) {
        for (const variant of hotspot.variants) {
          expect(variant.kind).toBe(hotspot.kind);
        }
      }
    }
  });

  it("variant prompts within one hotspot are all distinct", () => {
    for (const id of LAP_THEME_IDS) {
      for (const hotspot of ENVIRONMENT_HOTSPOTS[id]) {
        const text = hotspot.variants.map((v) => ("prompt" in v ? v.prompt : v.detail));
        expect(new Set(text).size).toBe(text.length);
      }
    }
  });

  it("choice variants have exactly one correct option", () => {
    for (const id of LAP_THEME_IDS) {
      for (const hotspot of ENVIRONMENT_HOTSPOTS[id]) {
        for (const variant of hotspot.variants) {
          if (variant.kind !== "choice") continue;
          expect(variant.options.filter((o) => o.correct).length).toBe(1);
        }
      }
    }
  });

  it("place variants' items each reference a real slot id", () => {
    for (const id of LAP_THEME_IDS) {
      for (const hotspot of ENVIRONMENT_HOTSPOTS[id]) {
        for (const variant of hotspot.variants) {
          if (variant.kind !== "place") continue;
          const slotIds = new Set(variant.slots.map((s) => s.id));
          for (const item of variant.items) {
            expect(slotIds.has(item.targetSlotId)).toBe(true);
          }
        }
      }
    }
  });

  it("pickVariant rotates through every variant and wraps around", () => {
    const hotspot = ENVIRONMENT_HOTSPOTS.train_station[0];
    const seen = hotspot.variants.map((_, i) => pickVariant(hotspot, i));
    expect(new Set(seen).size).toBe(hotspot.variants.length);
    expect(pickVariant(hotspot, hotspot.variants.length)).toBe(pickVariant(hotspot, 0));
  });

  it("no location's hotspots reference the other location's assets or ids", () => {
    const src = readFileSync(join(here, "environmentActivity.ts"), "utf8");
    const trainBlock = src.slice(src.indexOf("train_station: ["), src.indexOf("dino_dig: ["));
    const dinoBlock = src.slice(src.indexOf("dino_dig: ["), src.indexOf("};\n\nexport function hotspotsForLocation"));
    expect(trainBlock).not.toMatch(/dino_dig|fossil|dig_site/);
    expect(dinoBlock).not.toMatch(/train_station|ticket_booth|departure_board/);
  });
});
