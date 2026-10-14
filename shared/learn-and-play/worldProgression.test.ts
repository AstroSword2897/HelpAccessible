import { readFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { describe, expect, it } from "vitest";
import {
  PROGRESSION_CATALOG,
  PROGRESSION_COLLECTIONS,
  computeCollections,
  itemForInteraction,
  progressionItemById,
  isProgressionItemId,
} from "./worldProgression";
import { ENVIRONMENT_HOTSPOTS } from "./environmentActivity";
import { LAP_THEME_IDS } from "./themeRegistry";

const here = dirname(fileURLToPath(import.meta.url));

/**
 * Comments explain *why* a rule holds and legitimately name the thing being ruled out
 * ("never a threshold"), so scans for banned mechanics must look at code only.
 */
function codeWithoutComments(fileName: string): string {
  return readFileSync(join(here, fileName), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

describe("progression isolation from clinical and behavioural data", () => {
  it("source has no clinical, behavioural or reward-mechanic references", () => {
    const src = codeWithoutComments("worldProgression.ts");
    expect(src).not.toMatch(/createBehaviorEvent|behavior_events|patternIds|behaviorDataRevision/);
    expect(src).not.toMatch(/finalHelpLevel|helpLevel|promptStepCount|calculateStars/);
    expect(src).not.toMatch(/\bxp\b|experiencePoints|streak|leaderboard|lootBox|multiplier/i);
  });

  it("computeCollections takes exactly one required parameter and is deterministic", () => {
    expect(computeCollections.length).toBe(1);
    expect(computeCollections(["dino_dig.ammonite"])).toEqual(computeCollections(["dino_dig.ammonite"]));
  });

  it("itemForInteraction takes only the interaction's identity — no result, no correctness", () => {
    const src = codeWithoutComments("worldProgression.ts");
    const fn = src.slice(src.indexOf("export function itemForInteraction"));
    const signature = fn.slice(0, fn.indexOf("{"));
    const params = signature
      .slice(signature.indexOf("(") + 1, signature.lastIndexOf(")"))
      .split(",")
      .map((p) => p.trim().split(/[?:\s]/)[0])
      .filter(Boolean);
    // Exactly these three: an extra parameter (attempts, latency, ...) would let a result leak in.
    expect(params).toEqual(["locationId", "hotspotId", "variantIndex"]);
    expect(itemForInteraction.length).toBe(3);
    expect(signature).not.toMatch(/correct|result|trial|score|help/i);
  });

  it("nothing in the catalog is earned by a count, threshold or score", () => {
    const src = codeWithoutComments("worldProgression.ts");
    expect(src).not.toMatch(/threshold|minimumCount|requiredCount|atLeast/i);
    for (const item of PROGRESSION_CATALOG) {
      expect(Object.keys(item.earnedBy).sort()).toEqual(["hotspotId", "variantIndex"]);
    }
  });
});

describe("progression catalog shape", () => {
  it("item ids are unique", () => {
    const ids = PROGRESSION_CATALOG.map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("every item belongs to a declared collection in its own location", () => {
    for (const item of PROGRESSION_CATALOG) {
      const collection = PROGRESSION_COLLECTIONS.find((c) => c.id === item.collectionId);
      expect(collection, item.id).toBeDefined();
      expect(collection!.locationId).toBe(item.locationId);
    }
  });

  it("every collection holds at least one item", () => {
    for (const collection of PROGRESSION_COLLECTIONS) {
      expect(
        PROGRESSION_CATALOG.filter((i) => i.collectionId === collection.id).length,
        collection.id,
      ).toBeGreaterThan(0);
    }
  });

  it("every item is earned by a real hotspot variant that actually exists", () => {
    for (const item of PROGRESSION_CATALOG) {
      const hotspot = ENVIRONMENT_HOTSPOTS[item.locationId].find(
        (h) => h.id === item.earnedBy.hotspotId,
      );
      expect(hotspot, `${item.id} -> ${item.earnedBy.hotspotId}`).toBeDefined();
      expect(item.earnedBy.variantIndex).toBeLessThan(hotspot!.variants.length);
      expect(item.earnedBy.variantIndex).toBeGreaterThanOrEqual(0);
    }
  });

  it("no two items are earned by the same interaction", () => {
    const keys = PROGRESSION_CATALOG.map(
      (i) => `${i.locationId}:${i.earnedBy.hotspotId}:${i.earnedBy.variantIndex}`,
    );
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("explore hotspots earn nothing — they stay pure flavour", () => {
    for (const locationId of LAP_THEME_IDS) {
      for (const hotspot of ENVIRONMENT_HOTSPOTS[locationId]) {
        if (hotspot.kind !== "explore") continue;
        for (let i = 0; i < hotspot.variants.length; i += 1) {
          expect(itemForInteraction(locationId, hotspot.id, i), `${hotspot.id}#${i}`).toBeNull();
        }
      }
    }
  });

  it("discover interactions DO earn items, even though they are never submitted as trials", () => {
    expect(itemForInteraction("dino_dig", "dig_site_a", 0)?.id).toBe("dino_dig.ammonite");
    expect(itemForInteraction("dino_dig", "dig_site_b", 2)?.id).toBe("dino_dig.sea_shell");
  });

  it("an interaction never earns another location's item", () => {
    expect(itemForInteraction("train_station", "dig_site_a", 0)).toBeNull();
    expect(itemForInteraction("dino_dig", "ticket_booth", 0)).toBeNull();
  });

  it("lookup helpers agree with the catalog", () => {
    expect(isProgressionItemId("dino_dig.ammonite")).toBe(true);
    expect(isProgressionItemId("not.a.real.item")).toBe(false);
    expect(progressionItemById("dino_dig.ammonite")?.label).toBe("Ammonite");
    expect(progressionItemById("not.a.real.item")).toBeNull();
  });
});

describe("collections view", () => {
  it("shows unearned items too, so a collection reads as a place not a score", () => {
    const collections = computeCollections([]);
    const allItems = collections.flatMap((c) => c.items);
    expect(allItems.length).toBe(PROGRESSION_CATALOG.length);
    expect(allItems.every((i) => !i.earned)).toBe(true);
  });

  it("marks exactly the earned items", () => {
    // Passed in reverse: the view follows catalog order, never the order items were earned in.
    const collections = computeCollections(["train_station.dining_car", "dino_dig.ammonite"]);
    const earned = collections.flatMap((c) => c.items).filter((i) => i.earned).map((i) => i.id);
    const catalogOrder = PROGRESSION_COLLECTIONS.flatMap((c) =>
      PROGRESSION_CATALOG.filter((i) => i.collectionId === c.id).map((i) => i.id),
    ).filter((id) => id === "dino_dig.ammonite" || id === "train_station.dining_car");
    expect(catalogOrder).toHaveLength(2);
    expect(earned).toEqual(catalogOrder);
  });

  it("ignores unknown stored ids rather than inventing entries", () => {
    const collections = computeCollections(["ghost.item"]);
    expect(collections.flatMap((c) => c.items).some((i) => i.earned)).toBe(false);
  });
});
