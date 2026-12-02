/**
 * Plan 2.2: rule effectiveness, pure and deterministic (definitions: docs/behavior/RULE_EFFECTIVENESS.md).
 *
 * Read-only: nothing here is an input to the BLM, the gate or the client. Outcomes are associated with a rule,
 * never caused by it. Inputs carry child and household ids only so items can be grouped; outputs carry counts.
 */
import { OutcomeCalibration } from "./engine/outcomeCalibration";

const DAY_MS = 24 * 60 * 60 * 1000;

export const RuleEffectiveness = {
  /** Items mature this long after applied_at (the BLM window). */
  maturityDays: 28,
  /** Closed weeks the job looks back over; older closed weeks are already stored. */
  lookbackWeeks: 26,
  /** Trailing window for rates and review triggers, in closed weeks. */
  windowWeeks: 8,
  /** A released week below either minimum shows its counts as suppressed. */
  minAppliedPerWeek: 10,
  minHouseholdsPerWeek: 5,
  /** A trailing window shows rates only at or above both. */
  minMaturePerWindow: 20,
  minHouseholdsPerWindow: 5,
  triggers: {
    stallRate: 0.5,
    adverseRate: 0.2,
    applyRateMax: 0.1,
    applyRateMinRecommended: 50,
  },
  unrecordedVersion: "unrecorded",
} as const;

export type RuleItem = {
  childId: number;
  householdId: number;
  ruleId: string;
  interventionId: string;
  patternId: string;
  rulesetVersion: string | null;
  appliedAt: Date;
  reviewDate: Date | null;
};

/** ADR-019 / Package 2: displayedRecommendationIds are the ideas the caregiver's page showed at that apply. */
export type ChildSnapshot = { snapshotAt: Date; patternIds: string[]; displayedRecommendationIds: string[]; rulesetVersion: string | null };

/** Everything the computation needs about one child, with no cap on any list. */
export type ChildInput = {
  childId: number;
  householdId: number;
  items: RuleItem[];
  completions: { interventionId: string; completedAt: Date }[];
  snapshots: ChildSnapshot[];
  highSeverityAt: Date[];
};

export type WeekCounts = {
  recommended: number;
  applied: number;
  practising: number;
  pastReview: number;
  stalled: number;
  mature: number;
  improving: number;
  adverse: number;
  neutral: number;
  households: number;
};

export type WeeklyRow = WeekCounts & { rulesetVersion: string; ruleId: string; appliedWeek: string };

/** Monday (UTC) of the ISO week containing `date`, as YYYY-MM-DD. */
export function isoWeekStart(date: Date): string {
  const day = (date.getUTCDay() + 6) % 7; // Monday = 0
  const monday = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() - day));
  return monday.toISOString().slice(0, 10);
}

const weekStartMs = (week: string) => Date.parse(`${week}T00:00:00Z`);

/** A cohort week is closed once its last possible item is mature. */
export function isWeekClosed(week: string, now: Date): boolean {
  return weekStartMs(week) + (7 + RuleEffectiveness.maturityDays) * DAY_MS <= now.getTime();
}

const versionOf = (v: string | null) => v ?? RuleEffectiveness.unrecordedVersion;

type ItemOutcome = { practising: boolean; pastReview: boolean; stalled: boolean; mature: boolean; delta: number | null };

function itemOutcome(item: RuleItem, child: ChildInput, now: Date): ItemOutcome {
  const applied = item.appliedAt.getTime();
  const review = item.reviewDate?.getTime() ?? null;
  const triedBeforeReview = child.completions.some((c) => {
    const t = c.completedAt.getTime();
    return c.interventionId === item.interventionId && t >= applied && (review === null || t <= review);
  });
  const pastReview = review !== null && review < now.getTime();
  const mature = applied + RuleEffectiveness.maturityDays * DAY_MS <= now.getTime();
  let delta: number | null = null;
  if (mature) {
    const span = RuleEffectiveness.maturityDays * DAY_MS;
    const after = child.highSeverityAt.filter((d) => d.getTime() > applied && d.getTime() <= applied + span).length;
    const before = child.highSeverityAt.filter((d) => d.getTime() > applied - span && d.getTime() <= applied).length;
    delta = after - before;
  }
  return { practising: triedBeforeReview, pastReview, stalled: pastReview && !triedBeforeReview, mature, delta };
}

const emptyCounts = (): WeekCounts => ({
  recommended: 0,
  applied: 0,
  practising: 0,
  pastReview: 0,
  stalled: 0,
  mature: 0,
  improving: 0,
  adverse: 0,
  neutral: 0,
  households: 0,
});

function addOutcome(counts: WeekCounts, o: ItemOutcome): void {
  counts.applied += 1;
  if (o.practising) counts.practising += 1;
  if (o.pastReview) counts.pastReview += 1;
  if (o.stalled) counts.stalled += 1;
  if (o.delta === null) return;
  counts.mature += 1;
  if (o.delta <= -OutcomeCalibration.adverseHighCountDelta) counts.improving += 1;
  else if (o.delta >= OutcomeCalibration.adverseHighCountDelta) counts.adverse += 1;
  else counts.neutral += 1;
}

const keyOf = (version: string, ruleId: string, week: string) => `${version}\u0000${ruleId}\u0000${week}`;

/**
 * Children who saw the rule at an apply in each (version, rule, week): from snapshots, once per child per week.
 * "Saw" means displayed (ADR-019), not every idea the BLM generated.
 */
function recommendedChildren(children: ChildInput[], ruleIds: Iterable<string>): Map<string, Set<number>> {
  const out = new Map<string, Set<number>>();
  const rules = [...ruleIds].map((ruleId) => {
    const [patternId, interventionId] = ruleId.split("→");
    return { ruleId, patternId, interventionId };
  });
  for (const child of children) {
    for (const snap of child.snapshots) {
      const week = isoWeekStart(snap.snapshotAt);
      for (const r of rules) {
        if (!snap.patternIds.includes(r.patternId) || !snap.displayedRecommendationIds.includes(r.interventionId)) continue;
        const key = keyOf(versionOf(snap.rulesetVersion), r.ruleId, week);
        const set = out.get(key) ?? new Set<number>();
        set.add(child.childId);
        out.set(key, set);
      }
    }
  }
  return out;
}

/** Every rule id seen: applied items, plus every live pair the caller names (so unapplied rules still count). */
function allRuleIds(children: ChildInput[], liveRuleIds: Iterable<string>): Set<string> {
  const ids = new Set(liveRuleIds);
  for (const c of children) for (const i of c.items) ids.add(i.ruleId);
  return ids;
}

/** Closed cohort weeks within the lookback, one row per (version, rule, week) with anything in it. */
export function closedWeeklyRows(children: ChildInput[], liveRuleIds: Iterable<string>, now: Date): WeeklyRow[] {
  const earliest = now.getTime() - (RuleEffectiveness.lookbackWeeks * 7 + 7 + RuleEffectiveness.maturityDays) * DAY_MS;
  const inScope = (week: string) => isWeekClosed(week, now) && weekStartMs(week) >= earliest;
  const counts = new Map<string, WeekCounts>();
  const households = new Map<string, Set<number>>();
  const get = (key: string) => {
    const c = counts.get(key) ?? emptyCounts();
    counts.set(key, c);
    return c;
  };

  for (const child of children) {
    for (const item of child.items) {
      const week = isoWeekStart(item.appliedAt);
      if (!inScope(week)) continue;
      const key = keyOf(versionOf(item.rulesetVersion), item.ruleId, week);
      addOutcome(get(key), itemOutcome(item, child, now));
      const h = households.get(key) ?? new Set<number>();
      h.add(child.householdId);
      households.set(key, h);
    }
  }
  for (const [key, set] of recommendedChildren(children, allRuleIds(children, liveRuleIds))) {
    const week = key.split("\u0000")[2];
    if (inScope(week)) get(key).recommended = set.size;
  }

  return [...counts.entries()]
    .map(([key, c]) => {
      const [rulesetVersion, ruleId, appliedWeek] = key.split("\u0000");
      return { rulesetVersion, ruleId, appliedWeek, ...c, households: households.get(key)?.size ?? 0 };
    })
    .sort((a, b) => a.rulesetVersion.localeCompare(b.rulesetVersion) || a.ruleId.localeCompare(b.ruleId) || a.appliedWeek.localeCompare(b.appliedWeek));
}

export type Rates = {
  applyRate: number | null;
  practisingRate: number | null;
  stallRate: number | null;
  improvingRate: number | null;
  adverseRate: number | null;
};

const ratio = (n: number, d: number) => (d > 0 ? n / d : null);

export function ratesOf(c: WeekCounts): Rates {
  return {
    applyRate: ratio(c.applied, c.recommended),
    practisingRate: ratio(c.practising, c.applied),
    stallRate: ratio(c.stalled, c.pastReview),
    improvingRate: ratio(c.improving, c.mature),
    adverseRate: ratio(c.adverse, c.mature),
  };
}

export type TrailingWindow = WeekCounts & {
  rulesetVersion: string;
  ruleId: string;
  windowEnd: string;
  eligible: boolean;
  rates: Rates | null;
};

/**
 * The trailing `windowWeeks` closed weeks ending at `windowEnd`, for one rule key. Households are distinct
 * across the window (computed from inputs, not by adding weekly counts). Rates only when eligible.
 */
export function trailingWindow(
  children: ChildInput[],
  rulesetVersion: string,
  ruleId: string,
  windowEnd: string,
  now: Date,
): TrailingWindow {
  const endMs = weekStartMs(windowEnd);
  const startMs = endMs - (RuleEffectiveness.windowWeeks - 1) * 7 * DAY_MS;
  const inWindow = (week: string) => {
    const ms = weekStartMs(week);
    return ms >= startMs && ms <= endMs && isWeekClosed(week, now);
  };
  const c = emptyCounts();
  const houses = new Set<number>();
  for (const child of children) {
    for (const item of child.items) {
      if (item.ruleId !== ruleId || versionOf(item.rulesetVersion) !== rulesetVersion) continue;
      if (!inWindow(isoWeekStart(item.appliedAt))) continue;
      addOutcome(c, itemOutcome(item, child, now));
      houses.add(child.householdId);
    }
  }
  for (const [key, set] of recommendedChildren(children, [ruleId])) {
    const [version, , week] = key.split("\u0000");
    if (version === rulesetVersion && inWindow(week)) c.recommended += set.size;
  }
  c.households = houses.size;
  const eligible =
    c.mature >= RuleEffectiveness.minMaturePerWindow && c.households >= RuleEffectiveness.minHouseholdsPerWindow;
  return { ...c, rulesetVersion, ruleId, windowEnd, eligible, rates: eligible ? ratesOf(c) : null };
}

/**
 * D-20: what a window adds to the weeks already released for the same rule key: its items in weeks that are not
 * released (withheld as small, or not stored yet). Subtracting the released weeks from the window gives exactly this,
 * so if it is a small cell, the window must not be released either. Households are distinct, from the inputs.
 */
export function windowRemainder(
  children: ChildInput[],
  rulesetVersion: string,
  ruleId: string,
  windowEnd: string,
  releasedWeeks: ReadonlySet<string>,
  now: Date,
): { applied: number; households: number } {
  const endMs = weekStartMs(windowEnd);
  const startMs = endMs - (RuleEffectiveness.windowWeeks - 1) * 7 * DAY_MS;
  let applied = 0;
  const houses = new Set<number>();
  for (const child of children) {
    for (const item of child.items) {
      if (item.ruleId !== ruleId || versionOf(item.rulesetVersion) !== rulesetVersion) continue;
      const week = isoWeekStart(item.appliedAt);
      const ms = weekStartMs(week);
      if (ms < startMs || ms > endMs || !isWeekClosed(week, now) || releasedWeeks.has(week)) continue;
      applied += 1;
      houses.add(child.householdId);
    }
  }
  return { applied, households: houses.size };
}

export type WindowCounts = Pick<WeekCounts, "recommended" | "applied" | "pastReview" | "mature" | "households"> & {
  notYetMature: number;
};

export type ReleasedWindow = {
  rulesetVersion: string;
  ruleId: string;
  windowEnd: string;
  eligible: boolean;
  /** Why counts and rates are absent: the window is too small, or releasing it would reveal a withheld week. */
  withheld: "ineligible" | "differencing" | null;
  counts: WindowCounts | null;
  rates: Rates | null;
};

/** D-20: an eligible window is released only when its remainder after the released weeks is empty or not small. */
export function releaseWindow(w: TrailingWindow, remainder: { applied: number; households: number }): ReleasedWindow {
  const base = { rulesetVersion: w.rulesetVersion, ruleId: w.ruleId, windowEnd: w.windowEnd, eligible: w.eligible };
  if (!w.eligible) return { ...base, withheld: "ineligible", counts: null, rates: null };
  const smallRemainder =
    remainder.applied > 0 &&
    (remainder.applied < RuleEffectiveness.minAppliedPerWeek || remainder.households < RuleEffectiveness.minHouseholdsPerWeek);
  if (smallRemainder) return { ...base, withheld: "differencing", counts: null, rates: null };
  return {
    ...base,
    withheld: null,
    counts: {
      recommended: w.recommended,
      applied: w.applied,
      pastReview: w.pastReview,
      mature: w.mature,
      households: w.households,
      notYetMature: w.applied - w.mature,
    },
    rates: w.rates,
  };
}

export type FlagTrigger = "stall_rate" | "adverse_rate" | "apply_rate";

/** 2.2b: the triggers a window meets. An ineligible window (small cells) never flags. */
export function windowTriggers(w: TrailingWindow): FlagTrigger[] {
  if (!w.eligible || !w.rates) return [];
  const t = RuleEffectiveness.triggers;
  const out: FlagTrigger[] = [];
  if (w.rates.stallRate !== null && w.rates.stallRate >= t.stallRate) out.push("stall_rate");
  if (
    w.rates.adverseRate !== null &&
    w.rates.adverseRate >= t.adverseRate &&
    w.rates.adverseRate > (w.rates.improvingRate ?? 0)
  ) {
    out.push("adverse_rate");
  }
  if (w.rates.applyRate !== null && w.rates.applyRate <= t.applyRateMax && w.recommended >= t.applyRateMinRecommended) {
    out.push("apply_rate");
  }
  return out;
}

/** The most recent closed week at `now`: every trailing window ends there. */
export function latestClosedWeek(now: Date): string {
  const back = new Date(now.getTime() - (7 + RuleEffectiveness.maturityDays) * DAY_MS);
  return isoWeekStart(back);
}

export type ReleasedWeek = Omit<WeeklyRow, keyof WeekCounts> & {
  suppressed: boolean;
  counts: WeekCounts | null;
  rates: Rates | null;
};

/** Small-cell rule for anything released: below the weekly minimums, counts and rates are withheld. */
export function releaseWeek(row: WeeklyRow): ReleasedWeek {
  const { rulesetVersion, ruleId, appliedWeek, ...counts } = row;
  const suppressed =
    counts.applied < RuleEffectiveness.minAppliedPerWeek || counts.households < RuleEffectiveness.minHouseholdsPerWeek;
  return { rulesetVersion, ruleId, appliedWeek, suppressed, counts: suppressed ? null : counts, rates: suppressed ? null : ratesOf(counts) };
}
