/**
 * Plan 2.2: the daily rule-effectiveness batch (docs/behavior/RULE_EFFECTIVENESS.md).
 *
 * Reads care-plan items, completions, outcome snapshots and high-severity ABC events; writes closed cohort weeks
 * once and records review flags. It never feeds the BLM, the gate or the client. Recording takes a transaction
 * advisory lock, and writes are insert-only, so overlapping runs cannot double-count or rewrite a week.
 */
import { PATTERN_INTERVENTION_MAP } from "@shared/behavior/interventionRules";
import {
  closedWeeklyRows,
  latestClosedWeek,
  RuleEffectiveness,
  trailingWindow,
  windowTriggers,
  type ChildInput,
  type TrailingWindow,
} from "@shared/behavior/ruleEffectiveness";
import type { IStorage, NewRuleEffectivenessFlag } from "../storage/types";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Every live BLM rule id, so a rule that was recommended but never applied still has a row. */
export function liveRuleIds(): string[] {
  return Object.entries(PATTERN_INTERVENTION_MAP).flatMap(([patternId, rules]) =>
    rules.map((r) => `${patternId}→${r.interventionId}`),
  );
}

/** Earliest applied_at the job needs: the lookback, plus the newest week's close delay. */
export function inputsSince(now: Date): Date {
  return new Date(now.getTime() - (RuleEffectiveness.lookbackWeeks * 7 + 7 + RuleEffectiveness.maturityDays) * DAY_MS);
}

/** The window's aggregates as stored on a flag: counts and rates, no ids. */
export function windowMetrics(w: TrailingWindow): Record<string, number | null> {
  return {
    recommended: w.recommended,
    applied: w.applied,
    practising: w.practising,
    pastReview: w.pastReview,
    stalled: w.stalled,
    mature: w.mature,
    improving: w.improving,
    adverse: w.adverse,
    neutral: w.neutral,
    households: w.households,
    applyRate: w.rates?.applyRate ?? null,
    practisingRate: w.rates?.practisingRate ?? null,
    stallRate: w.rates?.stallRate ?? null,
    improvingRate: w.rates?.improvingRate ?? null,
    adverseRate: w.rates?.adverseRate ?? null,
  };
}

/** The trailing window ending at the latest closed week for every rule key that has data. */
export function currentWindows(children: ChildInput[], now: Date): TrailingWindow[] {
  const windowEnd = latestClosedWeek(now);
  const keys = new Map<string, { version: string; ruleId: string }>();
  for (const row of closedWeeklyRows(children, liveRuleIds(), now)) {
    keys.set(`${row.rulesetVersion}|${row.ruleId}`, { version: row.rulesetVersion, ruleId: row.ruleId });
  }
  return [...keys.values()].map((k) => trailingWindow(children, k.version, k.ruleId, windowEnd, now));
}

export async function runRuleEffectivenessJob(
  storage: IStorage,
  now: Date = new Date(),
): Promise<{ locked: boolean; weeksInserted: number; flagsInserted: number }> {
  const children = await storage.listRuleEffectivenessInputs(inputsSince(now));
  const weeks = closedWeeklyRows(children, liveRuleIds(), now);
  const flags: NewRuleEffectivenessFlag[] = currentWindows(children, now).flatMap((w) =>
    windowTriggers(w).map((trigger) => ({
      rulesetVersion: w.rulesetVersion,
      ruleId: w.ruleId,
      trigger,
      windowEnd: w.windowEnd,
      metricsJson: windowMetrics(w),
    })),
  );
  return storage.recordRuleEffectiveness(weeks, flags);
}

/** D-20: the longest random delay before the startup run, so instances started together don't all run at once. */
export const STARTUP_JITTER_MAX_MS = 10 * 60 * 1000;

/**
 * D-20: runs the job once shortly after startup (a random delay up to STARTUP_JITTER_MAX_MS), then daily. Before
 * this it ran only every 24 hours, so a deployment more often than daily meant it never ran. Returns both timers so
 * shutdown can stop them; the storage lock already makes overlapping runs safe.
 */
export function scheduleRuleEffectivenessJob(
  run: () => void,
  options: { random?: () => number; after?: typeof setTimeout; every?: typeof setInterval } = {},
): Array<ReturnType<typeof setInterval>> {
  const random = options.random ?? Math.random;
  const after = options.after ?? setTimeout;
  const every = options.every ?? setInterval;
  const startup = after(run, Math.floor(random() * STARTUP_JITTER_MAX_MS));
  return [startup as unknown as ReturnType<typeof setInterval>, every(run, DAY_MS)];
}
