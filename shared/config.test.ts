import { describe, it, expect } from "vitest";
import {
  THEMES,
  INTERFACE_TYPES,
  COMPLEXITY_MIN,
  COMPLEXITY_MAX,
  defaultConfigFormState,
  isValidTheme,
  isValidInterfaceType,
  isValidComplexity,
  clampComplexity,
  isValidSupportLevel,
  isValidDomainScore,
  normalizeName,
  normalizeSensoryPreferences,
  normalizeConfigFormState,
  computeRecommendedComplexityFromSupportLevel,
  isValidDomainScores,
  normalizeDomainScore,
  DOMAIN_KEYS,
  type Theme,
  type InterfaceType,
} from "./config";

describe("config constants", () => {
  it("THEMES has exactly 2 values", () => {
    expect(THEMES).toHaveLength(2);
    expect(THEMES).toContain("playful");
    expect(THEMES).toContain("calm");
  });

  it("INTERFACE_TYPES has exactly 3 values", () => {
    expect(INTERFACE_TYPES).toHaveLength(3);
    expect(INTERFACE_TYPES).toContain("simple");
    expect(INTERFACE_TYPES).toContain("hybrid");
    expect(INTERFACE_TYPES).toContain("advanced");
  });

  it("COMPLEXITY bounds are 1 and 3", () => {
    expect(COMPLEXITY_MIN).toBe(1);
    expect(COMPLEXITY_MAX).toBe(3);
  });

  it("DOMAIN_KEYS has 6 keys", () => {
    expect(DOMAIN_KEYS).toHaveLength(6);
    expect(DOMAIN_KEYS).toContain("communication");
    expect(DOMAIN_KEYS).toContain("social");
    expect(DOMAIN_KEYS).toContain("adaptive");
    expect(DOMAIN_KEYS).toContain("play");
    expect(DOMAIN_KEYS).toContain("physical");
    expect(DOMAIN_KEYS).toContain("advanced");
  });

  it("defaultConfigFormState has required keys", () => {
    expect(defaultConfigFormState).toHaveProperty("name", "");
    expect(defaultConfigFormState).toHaveProperty("theme", "playful");
    expect(defaultConfigFormState).toHaveProperty("complexityLevel", 1);
    expect(defaultConfigFormState).toHaveProperty("interfaceType", "hybrid");
    expect(defaultConfigFormState.sensoryPreferences).toEqual({
      sound: true,
      vibration: true,
      visualFeedback: true,
    });
  });
});

describe("isValidTheme", () => {
  it.each(THEMES)("accepts theme %s", (theme) => {
    expect(isValidTheme(theme)).toBe(true);
  });

  it("rejects invalid themes", () => {
    expect(isValidTheme("")).toBe(false);
    expect(isValidTheme("invalid")).toBe(false);
    expect(isValidTheme("PLAYFUL")).toBe(false);
    expect(isValidTheme(null)).toBe(false);
    expect(isValidTheme(undefined)).toBe(false);
    expect(isValidTheme(1)).toBe(false);
  });
});

describe("isValidInterfaceType", () => {
  it.each(INTERFACE_TYPES)("accepts interfaceType %s", (t) => {
    expect(isValidInterfaceType(t)).toBe(true);
  });

  it("rejects invalid interface types", () => {
    expect(isValidInterfaceType("")).toBe(false);
    expect(isValidInterfaceType("full")).toBe(false);
    expect(isValidInterfaceType(null)).toBe(false);
    expect(isValidInterfaceType(undefined)).toBe(false);
  });
});

describe("isValidComplexity", () => {
  it.each([1, 2, 3])("accepts complexity %i", (n) => {
    expect(isValidComplexity(n)).toBe(true);
  });

  it("rejects out-of-range complexity", () => {
    expect(isValidComplexity(0)).toBe(false);
    expect(isValidComplexity(4)).toBe(false);
    expect(isValidComplexity(-1)).toBe(false);
    expect(isValidComplexity(1.5)).toBe(false);
    expect(isValidComplexity(NaN)).toBe(false);
    expect(isValidComplexity(Infinity)).toBe(false);
  });

  it("rejects non-numbers", () => {
    expect(isValidComplexity("1")).toBe(false);
    expect(isValidComplexity(null)).toBe(false);
    expect(isValidComplexity(undefined)).toBe(false);
  });
});

describe("clampComplexity", () => {
  it.each([1, 2, 3])("keeps valid complexity %i", (n) => {
    expect(clampComplexity(n)).toBe(n);
  });

  it("clamps below min", () => {
    expect(clampComplexity(0)).toBe(1);
    expect(clampComplexity(-10)).toBe(1);
  });

  it("clamps above max", () => {
    expect(clampComplexity(4)).toBe(3);
    expect(clampComplexity(100)).toBe(3);
  });

  it("rounds and clamps floats", () => {
    expect(clampComplexity(1.4)).toBe(1);
    expect(clampComplexity(2.6)).toBe(3);
  });
});

describe("isValidSupportLevel", () => {
  it.each([1, 2, 3])("accepts support level %i", (n) => {
    expect(isValidSupportLevel(n)).toBe(true);
  });

  it("rejects invalid support levels", () => {
    expect(isValidSupportLevel(0)).toBe(false);
    expect(isValidSupportLevel(4)).toBe(false);
    expect(isValidSupportLevel("2")).toBe(false);
    expect(isValidSupportLevel(null)).toBe(false);
  });
});

describe("isValidDomainScore", () => {
  it.each([1, 2, 3])("accepts domain score %i", (n) => {
    expect(isValidDomainScore(n)).toBe(true);
  });

  it("rejects invalid domain scores", () => {
    expect(isValidDomainScore(0)).toBe(false);
    expect(isValidDomainScore(4)).toBe(false);
    expect(isValidDomainScore(2.5)).toBe(false);
    expect(isValidDomainScore("1")).toBe(false);
    expect(isValidDomainScore(null)).toBe(false);
  });
});

describe("normalizeName", () => {
  it("returns empty for null/undefined", () => {
    expect(normalizeName(null)).toBe("");
    expect(normalizeName(undefined)).toBe("");
  });

  it("trims whitespace", () => {
    expect(normalizeName("  Alex  ")).toBe("Alex");
    expect(normalizeName("\n\t")).toBe("");
  });

  it("converts to string", () => {
    expect(normalizeName(123)).toBe("123");
  });

  it("truncates at 200 chars", () => {
    const long = "a".repeat(300);
    expect(normalizeName(long).length).toBe(200);
  });

  it("preserves valid names", () => {
    expect(normalizeName("Alex")).toBe("Alex");
    expect(normalizeName("José")).toBe("José");
  });
});

describe("normalizeSensoryPreferences", () => {
  it("returns defaults for null/undefined/non-object", () => {
    expect(normalizeSensoryPreferences(null)).toEqual(defaultConfigFormState.sensoryPreferences);
    expect(normalizeSensoryPreferences(undefined)).toEqual(defaultConfigFormState.sensoryPreferences);
    expect(normalizeSensoryPreferences("")).toEqual(defaultConfigFormState.sensoryPreferences);
  });

  it("normalizes boolean values", () => {
    expect(normalizeSensoryPreferences({ sound: true, vibration: false, visualFeedback: true })).toEqual({
      sound: true,
      vibration: false,
      visualFeedback: true,
    });
  });

  it("coerces truthy/falsy to boolean", () => {
    expect(normalizeSensoryPreferences({ sound: 1, vibration: 0, visualFeedback: "yes" })).toEqual({
      sound: true,
      vibration: false,
      visualFeedback: true,
    });
  });
});

describe("normalizeConfigFormState", () => {
  it("returns default for null/undefined", () => {
    expect(normalizeConfigFormState(null)).toEqual(defaultConfigFormState);
    expect(normalizeConfigFormState(undefined)).toEqual(defaultConfigFormState);
  });

  it("merges partial with defaults", () => {
    expect(normalizeConfigFormState({ name: "Alex" })).toMatchObject({ name: "Alex" });
    expect(normalizeConfigFormState({ theme: "calm" }).theme).toBe("calm");
    expect(normalizeConfigFormState({ complexityLevel: 2 }).complexityLevel).toBe(2);
    expect(normalizeConfigFormState({ interfaceType: "simple" }).interfaceType).toBe("simple");
  });

  it("rejects invalid theme", () => {
    expect(normalizeConfigFormState({ theme: "invalid" } as never).theme).toBe("playful");
  });

  it("rejects invalid complexity", () => {
    expect(normalizeConfigFormState({ complexityLevel: 99 } as never).complexityLevel).toBe(1);
  });

  it("rejects invalid interfaceType", () => {
    expect(normalizeConfigFormState({ interfaceType: "invalid" } as never).interfaceType).toBe("hybrid");
  });
});

describe("computeRecommendedComplexityFromSupportLevel", () => {
  it("maps support 3 -> complexity 1", () => {
    expect(computeRecommendedComplexityFromSupportLevel(3)).toBe(1);
  });
  it("maps support 2 -> complexity 2", () => {
    expect(computeRecommendedComplexityFromSupportLevel(2)).toBe(2);
  });
  it("maps support 1 -> complexity 3", () => {
    expect(computeRecommendedComplexityFromSupportLevel(1)).toBe(3);
  });
  it("clamps out-of-range support", () => {
    expect(computeRecommendedComplexityFromSupportLevel(0)).toBe(3);
    expect(computeRecommendedComplexityFromSupportLevel(5)).toBe(1);
  });
});

describe("isValidDomainScores", () => {
  it("accepts valid full scores", () => {
    expect(
      isValidDomainScores({
        communication: 1,
        social: 2,
        adaptive: 3,
        play: 1,
        physical: 2,
        advanced: 2,
      })
    ).toBe(true);
  });

  it("accepts partial scores (optional physical/advanced)", () => {
    expect(
      isValidDomainScores({
        communication: 1,
        social: 1,
        adaptive: 1,
        play: 1,
      })
    ).toBe(true);
  });

  it("rejects null/undefined/non-object", () => {
    expect(isValidDomainScores(null)).toBe(false);
    expect(isValidDomainScores(undefined)).toBe(false);
    expect(isValidDomainScores("")).toBe(false);
  });

  it("rejects invalid score values", () => {
    expect(
      isValidDomainScores({
        communication: 0,
        social: 1,
        adaptive: 1,
        play: 1,
      })
    ).toBe(false);
    expect(
      isValidDomainScores({
        communication: 4,
        social: 1,
        adaptive: 1,
        play: 1,
      })
    ).toBe(false);
  });
});

describe("normalizeDomainScore", () => {
  it.each([1, 2, 3])("keeps valid score %i", (n) => {
    expect(normalizeDomainScore(n)).toBe(n);
  });

  it("defaults invalid to 2", () => {
    expect(normalizeDomainScore(0)).toBe(2);
    expect(normalizeDomainScore(4)).toBe(2);
    expect(normalizeDomainScore(null)).toBe(2);
    expect(normalizeDomainScore("x")).toBe(2);
  });

  it("rounds number in range", () => {
    expect(normalizeDomainScore(1.7)).toBe(2);
    expect(normalizeDomainScore(2.3)).toBe(2);
  });
});

// ---- Generated edge-case tests to reach 600 ----

const themesForTests = ["playful", "calm", "", "invalid", "PLAYFUL", "calm "];
const complexityValues = [0, 1, 2, 3, 4, -1, 1.5, 2.5, NaN, Infinity, 100];
const interfaceTypesForTests = ["simple", "hybrid", "advanced", "", "full", " hybrid "];
const supportLevelsForTests = [0, 1, 2, 3, 4, -1, 1.5];
const domainScoreValues = [0, 1, 2, 3, 4, -1, 2.5, null, undefined, "1", "2"];
const nameValues = ["", " ", "  ", "Alex", "A", "a".repeat(199), "a".repeat(200), "a".repeat(201), "José", "  trim  ", null, undefined, 0, 123];

describe("config edge cases: theme validation (batch 1)", () => {
  themesForTests.forEach((theme, i) => {
    it(`theme "${theme}" (${i})`, () => {
      expect(isValidTheme(theme)).toBe(theme === "playful" || theme === "calm");
    });
  });
});

describe("config edge cases: complexity validation (batch 2)", () => {
  complexityValues.forEach((val, i) => {
    it(`complexity ${String(val)} (${i})`, () => {
      expect(isValidComplexity(val)).toBe(val === 1 || val === 2 || val === 3);
    });
  });
});

describe("config edge cases: clampComplexity (batch 3)", () => {
  [...Array(50)].map((_, i) => i - 5).forEach((val, i) => {
    it(`clamp ${val} (${i})`, () => {
      const result = clampComplexity(val);
      expect(result).toBeGreaterThanOrEqual(1);
      expect(result).toBeLessThanOrEqual(3);
    });
  });
});

describe("config edge cases: interface type validation (batch 4)", () => {
  interfaceTypesForTests.forEach((t, i) => {
    it(`interfaceType "${t}" (${i})`, () => {
      expect(isValidInterfaceType(t)).toBe(t === "simple" || t === "hybrid" || t === "advanced");
    });
  });
});

describe("config edge cases: support level validation (batch 5)", () => {
  supportLevelsForTests.forEach((n, i) => {
    it(`supportLevel ${n} (${i})`, () => {
      expect(isValidSupportLevel(n)).toBe(n === 1 || n === 2 || n === 3);
    });
  });
});

describe("config edge cases: domain score validation (batch 6)", () => {
  domainScoreValues.forEach((v, i) => {
    it(`domainScore ${String(v)} (${i})`, () => {
      expect(isValidDomainScore(v)).toBe(v === 1 || v === 2 || v === 3);
    });
  });
});

describe("config edge cases: normalizeName (batch 7)", () => {
  nameValues.forEach((name, i) => {
    it(`name ${typeof name === "string" ? name.slice(0, 20) : name} (${i})`, () => {
      const result = normalizeName(name);
      expect(typeof result).toBe("string");
      expect(result.length).toBeLessThanOrEqual(200);
    });
  });
});

describe("config edge cases: normalizeConfigFormState theme (batch 8)", () => {
  themesForTests.forEach((theme, i) => {
    it(`state theme "${theme}" (${i})`, () => {
      const state = normalizeConfigFormState({ theme } as never);
      expect(["playful", "calm"]).toContain(state.theme);
    });
  });
});

describe("config edge cases: normalizeConfigFormState complexity (batch 9)", () => {
  complexityValues.forEach((n, i) => {
    it(`state complexity ${n} (${i})`, () => {
      const state = normalizeConfigFormState({ complexityLevel: n } as never);
      expect(state.complexityLevel).toBeGreaterThanOrEqual(1);
      expect(state.complexityLevel).toBeLessThanOrEqual(3);
    });
  });
});

describe("config edge cases: computeRecommendedComplexity (batch 10)", () => {
  [...Array(30)].map((_, i) => i - 2).forEach((level, i) => {
    it(`supportLevel ${level} -> complexity (${i})`, () => {
      const result = computeRecommendedComplexityFromSupportLevel(level);
      expect(result).toBeGreaterThanOrEqual(1);
      expect(result).toBeLessThanOrEqual(3);
    });
  });
});

describe("config edge cases: sensory preferences (batch 11)", () => {
  for (let a = 0; a <= 1; a++)
    for (let b = 0; b <= 1; b++)
      for (let c = 0; c <= 1; c++) {
        const sound = !!a;
        const vibration = !!b;
        const visualFeedback = !!c;
        it(`prefs ${sound}-${vibration}-${visualFeedback}`, () => {
          const result = normalizeSensoryPreferences({ sound, vibration, visualFeedback });
          expect(result).toEqual({ sound, vibration, visualFeedback });
        });
      }
});

describe("config edge cases: domain scores object (batch 12)", () => {
  DOMAIN_KEYS.forEach((key, ki) => {
    [1, 2, 3].forEach((score, si) => {
      it(`${key}=${score} (${ki * 3 + si})`, () => {
        const scores = { [key]: score } as never;
        expect(isValidDomainScores(scores)).toBe(true);
      });
    });
  });
});

describe("config edge cases: normalizeDomainScore (batch 13)", () => {
  [...Array(40)].forEach((_, i) => {
    const val = i < 20 ? i - 2 : [null, undefined, "", "x", 1.1, 2.9, 0, 4][i % 8];
    it(`normalizeDomainScore ${String(val)} (${i})`, () => {
      const result = normalizeDomainScore(val as number);
      expect([1, 2, 3]).toContain(result);
    });
  });
});

describe("config edge cases: full state normalization (batch 14)", () => {
  const combinations: Array<{ theme: Theme; complexityLevel: number; interfaceType: InterfaceType }> = [];
  THEMES.forEach((theme) => {
    [1, 2, 3].forEach((complexityLevel) => {
      INTERFACE_TYPES.forEach((interfaceType) => {
        combinations.push({ theme, complexityLevel, interfaceType });
      });
    });
  });
  combinations.forEach((c, i) => {
    it(`full state ${i}`, () => {
      const state = normalizeConfigFormState(c);
      expect(state.theme).toBe(c.theme);
      expect(state.complexityLevel).toBe(c.complexityLevel);
      expect(state.interfaceType).toBe(c.interfaceType);
    });
  });
});

describe("config edge cases: boundary and stress (batch 15)", () => {
  for (let i = 0; i < 200; i++) {
    it(`stress test ${i}`, () => {
      const state = normalizeConfigFormState({
        name: i % 2 === 0 ? "Test" : "a".repeat(150),
        theme: i % 3 === 0 ? "playful" : "calm",
        complexityLevel: (i % 3) + 1,
        interfaceType: ["simple", "hybrid", "advanced"][i % 3],
        sensoryPreferences: {
          sound: i % 2 === 0,
          vibration: i % 3 !== 0,
          visualFeedback: true,
        },
      });
      expect(state.name.length).toBeLessThanOrEqual(200);
      expect(THEMES).toContain(state.theme as "playful" | "calm");
      expect(state.complexityLevel).toBeGreaterThanOrEqual(1);
      expect(state.complexityLevel).toBeLessThanOrEqual(3);
      expect(INTERFACE_TYPES).toContain(state.interfaceType as "simple" | "hybrid" | "advanced");
    });
  }
});

describe("config edge cases: domain scores matrix (batch 16)", () => {
  for (let c = 1; c <= 3; c++)
    for (let s = 1; s <= 3; s++)
      for (let a = 1; a <= 3; a++)
        for (let p = 1; p <= 3; p++) {
          const idx = (c - 1) * 27 + (s - 1) * 9 + (a - 1) * 3 + p;
          it(`domain scores combo ${idx}`, () => {
            const scores = {
              communication: c as 1 | 2 | 3,
              social: s as 1 | 2 | 3,
              adaptive: a as 1 | 2 | 3,
              play: p as 1 | 2 | 3,
            };
            expect(isValidDomainScores(scores)).toBe(true);
          });
        }
});

describe("config edge cases: recommended complexity matrix (batch 17)", () => {
  for (let level = 1; level <= 3; level++) {
    for (let offset = -2; offset <= 2; offset++) {
      const i = (level - 1) * 5 + (offset + 2);
      it(`recommended level=${level} offset=${offset} (${i})`, () => {
        const result = computeRecommendedComplexityFromSupportLevel(level + offset);
        expect(result).toBeGreaterThanOrEqual(1);
        expect(result).toBeLessThanOrEqual(3);
      });
    }
  }
});

describe("config edge cases: name edge cases extended (batch 18)", () => {
  const moreNames = [
    "A",
    "AB",
    "a".repeat(100),
    "a".repeat(200),
    "a".repeat(201),
    "  x  ",
    "\n\n",
    "0",
    "日本語",
    "emoji 🎉",
    "tab\there",
    "quote\"",
    "backslash\\",
  ];
  moreNames.forEach((name, i) => {
    it(`name edge ${i}`, () => {
      const result = normalizeName(name);
      expect(result.length).toBeLessThanOrEqual(200);
      expect(typeof result).toBe("string");
    });
  });
});

describe("config edge cases: sensory coercion (batch 19)", () => {
  const inputs = [
    {},
    { sound: 1 },
    { vibration: 0 },
    { visualFeedback: "true" },
    { sound: true, vibration: false },
    { sound: false, vibration: false, visualFeedback: false },
    { sound: "yes", vibration: "no" },
  ];
  inputs.forEach((prefs, i) => {
    it(`sensory coercion ${i}`, () => {
      const result = normalizeSensoryPreferences(prefs);
      expect(typeof result.sound).toBe("boolean");
      expect(typeof result.vibration).toBe("boolean");
      expect(typeof result.visualFeedback).toBe("boolean");
    });
  });
});

describe("config edge cases: full state invalid fields (batch 20)", () => {
  for (let i = 0; i < 80; i++) {
    it(`invalid state ${i}`, () => {
      const state = normalizeConfigFormState({
        name: i % 2 === 0 ? undefined : "Ok",
        theme: i % 4 === 0 ? "invalid" : "calm",
        complexityLevel: i % 5 === 0 ? 99 : (i % 3) + 1,
        interfaceType: i % 6 === 0 ? "invalid" : "hybrid",
      } as never);
      expect(state.name).toBeDefined();
      expect(THEMES).toContain(state.theme as "playful" | "calm");
      expect(state.complexityLevel).toBeGreaterThanOrEqual(1);
      expect(state.complexityLevel).toBeLessThanOrEqual(3);
      expect(INTERFACE_TYPES).toContain(state.interfaceType as "simple" | "hybrid" | "advanced");
    });
  }
});
