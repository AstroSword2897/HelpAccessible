/**
 * AUX-3: Large matrix of config/domain invariants (automated regression net).
 */
import { describe, it, expect } from "vitest";
import type { AssessmentDomainScores } from "./schema";
import {
  THEMES,
  INTERFACE_TYPES,
  normalizeConfigFormState,
  defaultConfigFormState,
  normalizeName,
  isValidDomainScores,
  clampComplexity,
  computeRecommendedComplexityFromSupportLevel,
} from "./config";

describe("Config form: exhaustive theme × complexity × interface × sensory", () => {
  const sensoryOpts = [
    { sound: true, vibration: true, visualFeedback: true },
    { sound: false, vibration: true, visualFeedback: true },
    { sound: true, vibration: false, visualFeedback: true },
    { sound: true, vibration: true, visualFeedback: false },
    { sound: false, vibration: false, visualFeedback: true },
    { sound: false, vibration: true, visualFeedback: false },
    { sound: true, vibration: false, visualFeedback: false },
    { sound: false, vibration: false, visualFeedback: false },
  ];

  for (const theme of THEMES) {
    for (const complexityLevel of [1, 2, 3] as const) {
      for (const interfaceType of INTERFACE_TYPES) {
        for (const sensoryPreferences of sensoryOpts) {
          it(`normalizes ${theme} c${complexityLevel} ${interfaceType} sensory=${JSON.stringify(sensoryPreferences)}`, () => {
            const s = normalizeConfigFormState({
              theme,
              complexityLevel,
              interfaceType,
              sensoryPreferences,
            });
            expect(s.theme).toBe(theme);
            expect(s.complexityLevel).toBe(complexityLevel);
            expect(s.interfaceType).toBe(interfaceType);
            expect(s.sensoryPreferences).toEqual(sensoryPreferences);
          });
        }
      }
    }
  }
});

describe("Domain scores: all 1–3 combinations (six domains)", () => {
  const v = [1, 2, 3] as const;
  for (const communication of v) {
    for (const social of v) {
      for (const adaptive of v) {
        for (const play of v) {
          for (const physical of v) {
            for (const advanced of v) {
              const scores: AssessmentDomainScores = {
                communication,
                social,
                adaptive,
                play,
                physical,
                advanced,
              };
              it(`validates ${JSON.stringify(scores)}`, () => {
                expect(isValidDomainScores(scores)).toBe(true);
              });
            }
          }
        }
      }
    }
  }
});

describe("normalizeName: length boundary matrix (AUX-3 bulk)", () => {
  for (let len = 0; len < 1000; len++) {
    it(`truncates or keeps name of length ${len}`, () => {
      const raw = "x".repeat(len);
      const n = normalizeName(raw);
      expect(n.length).toBeLessThanOrEqual(200);
      if (len <= 200) expect(n).toBe(raw);
      else expect(n).toBe(raw.slice(0, 200));
    });
  }
});

describe("Support level → recommended complexity (all levels)", () => {
  for (const sl of [1, 2, 3]) {
    it(`support ${sl} maps to complexity ${computeRecommendedComplexityFromSupportLevel(sl)}`, () => {
      const c = computeRecommendedComplexityFromSupportLevel(sl);
      expect(c).toBeGreaterThanOrEqual(1);
      expect(c).toBeLessThanOrEqual(3);
    });
  }
});

describe("clampComplexity edge integers", () => {
  for (let n = -50; n <= 50; n++) {
    it(`clamp ${n}`, () => {
      const c = clampComplexity(n);
      expect(c).toBeGreaterThanOrEqual(1);
      expect(c).toBeLessThanOrEqual(3);
    });
  }
});

describe("default config stability", () => {
  it("normalize empty partial returns defaults", () => {
    expect(normalizeConfigFormState({})).toEqual(defaultConfigFormState);
    expect(normalizeConfigFormState(undefined)).toEqual(defaultConfigFormState);
  });
});
