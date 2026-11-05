/**
 * AUX-97 F-1a: an additive forecast field can't change any recommendation.
 *
 * AUX-97's AC: a forecasting model writes a new field (e.g. forecasted_plateau_risk) that "is
 * additive and does not alter any existing recommendation's confidence score", and every
 * recommendation stays traceable to a deterministic rule. No forecast exists yet, so this guards the
 * AC in advance. Every pattern the matcher detects is given forecast-shaped fields before scoring,
 * and the whole pipeline is run over the golden corpus: scoring, inferences, recommendations, their
 * priorities, order, suppression and trace must come out identical once those fields are stripped.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { runBehaviorPipeline } from "./pipeline";
import type { PipelineResult } from "./types";
import { GOLDEN_MASTER_FIXTURES, FIXED_NOW } from "./fixtures/goldenMaster";
import { interventionIdSchema } from "../interventionCatalog";
import type { RecommendationEngineContext } from "../interventionRules";

/** Fields attached to each detected pattern, or null to leave patterns untouched. */
const injection = vi.hoisted(() => ({
  fields: null as null | ((index: number, count: number) => Record<string, unknown>),
}));

vi.mock("./matchers/registry", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./matchers/registry")>();
  return {
    ...actual,
    // The pipeline's entry point (M2 added the held-back ids alongside the patterns).
    detectPatternsWithRegistryDetailed: (...args: Parameters<typeof actual.detectPatternsWithRegistryDetailed>) => {
      const result = actual.detectPatternsWithRegistryDetailed(...args);
      const fields = injection.fields;
      const { patterns } = result;
      return fields ? { ...result, patterns: patterns.map((p, i) => ({ ...p, ...fields(i, patterns.length) })) } : result;
    },
  };
});

const FORECAST_KEYS = new Set(["forecastedPlateauRisk", "forecasted_plateau_risk", "forecastedRegressionRisk", "forecast"]);

/** Shapes a forecasting model could plausibly write next to a pattern. */
const FORECASTS: Record<string, (index: number, count: number) => Record<string, unknown>> = {
  "zero risk": () => ({ forecastedPlateauRisk: 0, forecasted_plateau_risk: 0 }),
  "maximum risk": () => ({ forecastedPlateauRisk: 1, forecasted_plateau_risk: 1 }),
  "risk varying by pattern": (i, n) => ({ forecastedPlateauRisk: (i + 1) / (n + 1), forecastedRegressionRisk: 1 - (i + 1) / (n + 1) }),
  "nested forecast object": (i) => ({
    forecast: { plateauRisk: 0.9, regressionRisk: 0.05 * i, modelVersion: "forecast-test", horizonDays: 28 },
  }),
};

const HOURS = 60 * 60 * 1000;
/** A caregiver who completed and was shown every intervention recently: cooldowns and outcome feedback both engage. */
const busyContext: RecommendationEngineContext = {
  lastCompletedAtByIntervention: Object.fromEntries(
    interventionIdSchema.options.map((id, i) => [id, new Date(FIXED_NOW.getTime() - (i + 1) * 6 * HOURS).toISOString()]),
  ),
  recommendationCountsSince28d: Object.fromEntries(interventionIdSchema.options.map((id, i) => [id, 2 + i])),
  completionCountsSince28d: Object.fromEntries(interventionIdSchema.options.map((id, i) => [id, i % 3])),
};

const SETTINGS = [
  { usePatternRegistry: false, applyOutcomeFeedback: false, engineContext: undefined },
  { usePatternRegistry: true, applyOutcomeFeedback: false, engineContext: undefined },
  { usePatternRegistry: true, applyOutcomeFeedback: true, engineContext: busyContext },
  { usePatternRegistry: false, applyOutcomeFeedback: true, engineContext: busyContext },
];

function run(fixture: (typeof GOLDEN_MASTER_FIXTURES)[number], settings: (typeof SETTINGS)[number]) {
  return runBehaviorPipeline({
    childId: 1,
    behaviorEvents: fixture.behaviorEvents,
    tabletEvents: fixture.tabletEvents,
    now: FIXED_NOW,
    ...settings,
  });
}

/** A copy without the injected fields and without stage timings (wall-clock, not behaviour). */
function comparable(result: PipelineResult): unknown {
  const strip = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(strip);
    if (value && typeof value === "object" && !(value instanceof Date)) {
      return Object.fromEntries(
        Object.entries(value)
          .filter(([key]) => !FORECAST_KEYS.has(key) && key !== "stageDurationsMs")
          .map(([key, v]) => [key, strip(v)]),
      );
    }
    return value;
  };
  return strip(result);
}

const hasForecastKey = (patterns: readonly object[]) => patterns.some((p) => Object.keys(p).some((k) => FORECAST_KEYS.has(k)));

describe("an additive forecast field changes no recommendation (AUX-97)", () => {
  afterEach(() => {
    injection.fields = null;
  });

  for (const [forecastName, fields] of Object.entries(FORECASTS)) {
    it(`${forecastName}: every golden fixture, matcher mode and feedback setting is unchanged`, () => {
      let patternsSeen = 0;
      let recommendationsSeen = 0;
      for (const fixture of GOLDEN_MASTER_FIXTURES) {
        for (const settings of SETTINGS) {
          injection.fields = null;
          const baseline = run(fixture, settings);
          injection.fields = fields;
          const withForecast = run(fixture, settings);
          const label = `${fixture.id} ${JSON.stringify({ ...settings, engineContext: Boolean(settings.engineContext) })}`;

          expect(comparable(withForecast), label).toEqual(comparable(baseline));
          // Each recommendation's priority, and what triggered it, explicitly.
          expect(
            withForecast.recommendations.map((r) => [r.interventionId, r.effectivePriority, r.triggeredByPatterns]),
            label,
          ).toEqual(baseline.recommendations.map((r) => [r.interventionId, r.effectivePriority, r.triggeredByPatterns]));
          // The field really reached the pipeline (the feedback path rebuilds patterns, so it may drop it there).
          if (baseline.patterns.length > 0 && !settings.applyOutcomeFeedback) {
            expect(hasForecastKey(withForecast.patterns), label).toBe(true);
          }
          patternsSeen += baseline.patterns.length;
          recommendationsSeen += baseline.recommendations.length;
        }
      }
      // The corpus must exercise recommendations, or the comparison proves nothing.
      expect(patternsSeen).toBeGreaterThan(0);
      expect(recommendationsSeen).toBeGreaterThan(0);
    });
  }

  it("every recommendation still traces to a deterministic pattern → intervention rule", () => {
    injection.fields = FORECASTS["risk varying by pattern"];
    for (const fixture of GOLDEN_MASTER_FIXTURES) {
      for (const settings of SETTINGS) {
        const result = run(fixture, settings);
        for (const rec of result.recommendations) {
          expect(rec.triggeredByPatterns.length).toBeGreaterThan(0);
          for (const step of rec.trace) expect(step.ruleId).toMatch(/^[A-Z_]+→[A-Z_]+$/);
        }
      }
    }
  });
});
