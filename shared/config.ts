/**
 * Config validation and defaults for child profile and assessment.
 * Used by Configuration UI and API; fully unit-tested.
 */

import type { AssessmentDomainScores } from "./schema";
import { computeRecommendedComplexity } from "./assessment/deterministicScoring";

export const THEMES = ["playful", "calm"] as const;
export type Theme = (typeof THEMES)[number];

export const INTERFACE_TYPES = ["simple", "hybrid", "advanced"] as const;
export type InterfaceType = (typeof INTERFACE_TYPES)[number];

export const COMPLEXITY_MIN = 1;
export const COMPLEXITY_MAX = 3;

export const SUPPORT_LEVELS = [1, 2, 3] as const;
export type SupportLevel = (typeof SUPPORT_LEVELS)[number];

export const DOMAIN_KEYS: (keyof AssessmentDomainScores)[] = [
  "communication",
  "social",
  "adaptive",
  "play",
  "physical",
  "advanced",
];

export interface ConfigFormState {
  name: string;
  theme: string;
  complexityLevel: number;
  interfaceType: string;
  sensoryPreferences: { sound: boolean; vibration: boolean; visualFeedback: boolean };
}

export const defaultConfigFormState: ConfigFormState = {
  name: "",
  theme: "playful",
  complexityLevel: 1,
  interfaceType: "hybrid",
  sensoryPreferences: { sound: true, vibration: true, visualFeedback: true },
};

export function isValidTheme(value: unknown): value is Theme {
  return typeof value === "string" && THEMES.includes(value as Theme);
}

export function isValidInterfaceType(value: unknown): value is InterfaceType {
  return typeof value === "string" && INTERFACE_TYPES.includes(value as InterfaceType);
}

export function isValidComplexity(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= COMPLEXITY_MIN && value <= COMPLEXITY_MAX;
}

export function clampComplexity(value: number): number {
  return Math.max(COMPLEXITY_MIN, Math.min(COMPLEXITY_MAX, Math.round(value)));
}

export function isValidSupportLevel(value: unknown): value is SupportLevel {
  return typeof value === "number" && SUPPORT_LEVELS.includes(value as SupportLevel);
}

export function isValidDomainScore(value: unknown): value is 1 | 2 | 3 {
  return value === 1 || value === 2 || value === 3;
}

export function normalizeName(name: unknown): string {
  if (name == null) return "";
  const s = String(name).trim();
  return s.length > 200 ? s.slice(0, 200) : s;
}

export function normalizeSensoryPreferences(
  prefs: unknown
): { sound: boolean; vibration: boolean; visualFeedback: boolean } {
  if (prefs == null || typeof prefs !== "object") return defaultConfigFormState.sensoryPreferences;
  const o = prefs as Record<string, unknown>;
  return {
    sound: Boolean(o.sound),
    vibration: Boolean(o.vibration),
    visualFeedback: Boolean(o.visualFeedback),
  };
}

export function normalizeConfigFormState(partial: Partial<ConfigFormState> | null | undefined): ConfigFormState {
  if (partial == null) return defaultConfigFormState;
  return {
    name: normalizeName(partial.name),
    theme: isValidTheme(partial.theme) ? partial.theme : defaultConfigFormState.theme,
    complexityLevel: isValidComplexity(partial.complexityLevel) ? partial.complexityLevel : defaultConfigFormState.complexityLevel,
    interfaceType: isValidInterfaceType(partial.interfaceType) ? partial.interfaceType : defaultConfigFormState.interfaceType,
    sensoryPreferences: normalizeSensoryPreferences(partial.sensoryPreferences),
  };
}

export function computeRecommendedComplexityFromSupportLevel(supportLevel: number): number {
  return computeRecommendedComplexity(clampComplexity(supportLevel));
}

export function isValidDomainScores(scores: unknown): scores is AssessmentDomainScores {
  if (scores == null || typeof scores !== "object") return false;
  const o = scores as Record<string, unknown>;
  for (const key of DOMAIN_KEYS) {
    const v = o[key];
    if (v !== undefined && !isValidDomainScore(v)) return false;
  }
  return true;
}

export function normalizeDomainScore(value: unknown): 1 | 2 | 3 {
  if (isValidDomainScore(value)) return value;
  const n = Number(value);
  if (Number.isInteger(n) && n >= 1 && n <= 3) return n as 1 | 2 | 3;
  return 2;
}
