import { readFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { describe, expect, it } from "vitest";
import {
  CUSTOMIZATION_OPTIONS,
  CUSTOMIZATION_OPTION_IDS,
  DEFAULT_CUSTOMIZATION_CHOICES,
  customizationOptionById,
  customizationOptionsForLocation,
  isCustomizationValueId,
  resolveCustomizationChoices,
} from "./worldCustomization";
import { LAP_THEME_IDS } from "./themeRegistry";

const here = dirname(fileURLToPath(import.meta.url));
/** Comments legitimately name what is ruled out, so scan code only. */
const src = readFileSync(join(here, "worldCustomization.ts"), "utf8")
  .replace(/\/\*[\s\S]*?\*\//g, "")
  .replace(/(^|[^:])\/\/.*$/gm, "$1");

describe("customization never infers anything from how the child plays", () => {
  it("source reads no trial, ability, affinity or theme-resolution signal", () => {
    expect(src).not.toMatch(/TrialResult|trialId|correct\b|finalHelpLevel|promptStepCount/);
    expect(src).not.toMatch(/resolveLapTheme|iaIndependentLevels|ia_affinity|affinity/i);
    expect(src).not.toMatch(/inferred|predict|recommend|suggestFor/i);
  });

  it("source has no reward-mechanic concepts", () => {
    expect(src).not.toMatch(/\bxp\b|experiencePoints|streak|leaderboard|lootBox|multiplier|combo/i);
  });

  it("resolveCustomizationChoices is pure, single-argument and deterministic", () => {
    expect(resolveCustomizationChoices.length).toBe(1);
    const a = resolveCustomizationChoices({ "dino_dig.pennant": "blue" });
    const b = resolveCustomizationChoices({ "dino_dig.pennant": "blue" });
    expect(a).toEqual(b);
  });

  it("every value is a preset id — nothing free-text can be stored", () => {
    for (const option of CUSTOMIZATION_OPTIONS) {
      expect(option.values.length).toBeGreaterThan(1);
      for (const value of option.values) {
        expect(value.id).toMatch(/^[a-z0-9_]+$/);
      }
    }
  });
});

describe("customization catalog shape", () => {
  it("option ids are unique and location-prefixed", () => {
    expect(new Set(CUSTOMIZATION_OPTION_IDS).size).toBe(CUSTOMIZATION_OPTION_IDS.length);
    for (const option of CUSTOMIZATION_OPTIONS) {
      expect(option.id.startsWith(`${option.locationId}.`)).toBe(true);
    }
  });

  it("value ids are unique within an option", () => {
    for (const option of CUSTOMIZATION_OPTIONS) {
      const ids = option.values.map((v) => v.id);
      expect(new Set(ids).size, option.id).toBe(ids.length);
    }
  });

  it("every location offers at least one option", () => {
    for (const locationId of LAP_THEME_IDS) {
      expect(customizationOptionsForLocation(locationId).length, locationId).toBeGreaterThan(0);
    }
  });

  it("defaults name a real value for every option and are never random", () => {
    for (const option of CUSTOMIZATION_OPTIONS) {
      const value = DEFAULT_CUSTOMIZATION_CHOICES[option.id];
      expect(isCustomizationValueId(option.id, value), option.id).toBe(true);
    }
    expect(src).not.toMatch(/Math\.random|shuffle|randomInt/);
  });

  it("lookup helpers agree with the catalog", () => {
    expect(customizationOptionById("dino_dig.pennant")?.label).toBe("Camp Pennant");
    expect(customizationOptionById("nope")).toBeNull();
    expect(isCustomizationValueId("dino_dig.pennant", "blue")).toBe(true);
    expect(isCustomizationValueId("dino_dig.pennant", "chartreuse")).toBe(false);
    expect(isCustomizationValueId("nope", "blue")).toBe(false);
  });
});

describe("resolving stored choices", () => {
  it("returns the full default map when nothing is stored", () => {
    expect(resolveCustomizationChoices(null)).toEqual(DEFAULT_CUSTOMIZATION_CHOICES);
    expect(resolveCustomizationChoices(undefined)).toEqual(DEFAULT_CUSTOMIZATION_CHOICES);
    expect(resolveCustomizationChoices("garbage")).toEqual(DEFAULT_CUSTOMIZATION_CHOICES);
  });

  it("keeps valid stored choices and defaults the rest", () => {
    const resolved = resolveCustomizationChoices({ "dino_dig.pennant": "blue" });
    expect(resolved["dino_dig.pennant"]).toBe("blue");
    expect(resolved["train_station.banner"]).toBe(DEFAULT_CUSTOMIZATION_CHOICES["train_station.banner"]);
  });

  it("falls back rather than throwing when a stored value left the catalog", () => {
    const resolved = resolveCustomizationChoices({
      "dino_dig.pennant": "retired_colour",
      "unknown.option": "whatever",
    });
    expect(resolved["dino_dig.pennant"]).toBe(DEFAULT_CUSTOMIZATION_CHOICES["dino_dig.pennant"]);
    expect(resolved).not.toHaveProperty("unknown.option");
  });

  it("always returns a value for every known option", () => {
    const resolved = resolveCustomizationChoices({});
    expect(Object.keys(resolved).sort()).toEqual([...CUSTOMIZATION_OPTION_IDS].sort());
  });
});
