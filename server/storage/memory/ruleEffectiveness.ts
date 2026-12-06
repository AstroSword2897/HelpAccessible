/** Plan 2.2 storage in memory, matching Postgres: uncapped reads, insert-only writes, highest revision on read. */
import type { RuleEffectivenessFlagRow } from "@shared/schema";
import type { ChildInput, WeeklyRow } from "@shared/behavior/ruleEffectiveness";
import { RuleEffectiveness } from "@shared/behavior/ruleEffectiveness";
import type { MemoryStorage } from "../MemoryStorage";
import type { NewRuleEffectivenessFlag } from "../types";

const DAY_MS = 24 * 60 * 60 * 1000;
const weekKey = (w: Pick<WeeklyRow, "rulesetVersion" | "ruleId" | "appliedWeek">) => `${w.rulesetVersion}|${w.ruleId}|${w.appliedWeek}`;
const flagKey = (f: NewRuleEffectivenessFlag) => `${f.rulesetVersion}|${f.ruleId}|${f.trigger}|${f.windowEnd}`;

export async function listRuleEffectivenessInputs(store: MemoryStorage, since: Date): Promise<ChildInput[]> {
  const sinceMs = since.getTime();
  const households = new Map<number, number>();
  const household = (childId: number) => store.childProfiles.get(childId)?.userId ?? null;
  const ruleItems = store.carePlanItems.filter(
    (i) => i.sourceRuleId != null && i.appliedAt != null && new Date(i.appliedAt).getTime() >= sinceMs,
  );
  for (const i of ruleItems) {
    const h = household(i.childId);
    if (h != null) households.set(i.childId, h);
  }
  for (const s of store.outcomeSnapshotsList) {
    const h = household(s.childId);
    if (h != null && s.snapshotAt.getTime() >= sinceMs) households.set(s.childId, h);
  }
  const eventsFrom = sinceMs - RuleEffectiveness.maturityDays * DAY_MS;
  return [...households.entries()].map(([childId, householdId]) => ({
    childId,
    householdId,
    items: ruleItems
      .filter((i) => i.childId === childId)
      .map((i) => ({
        childId,
        householdId,
        ruleId: i.sourceRuleId!,
        interventionId: i.interventionId ?? i.sourceRuleId!.split("→")[1],
        patternId: i.sourcePatternId ?? i.sourceRuleId!.split("→")[0],
        rulesetVersion: i.rulesetVersion ?? null,
        appliedAt: new Date(i.appliedAt!),
        reviewDate: i.reviewDate ? new Date(i.reviewDate) : null,
      })),
    completions: store.interventionCompletionsList
      .filter((c) => c.childId === childId && new Date(c.completedAt).getTime() >= sinceMs)
      .map((c) => ({ interventionId: c.interventionId, completedAt: new Date(c.completedAt) })),
    snapshots: store.outcomeSnapshotsList
      .filter((s) => s.childId === childId && s.snapshotAt.getTime() >= sinceMs)
      .map((s) => ({ snapshotAt: s.snapshotAt, patternIds: s.patternIds, displayedRecommendationIds: s.recommendationLineage?.displayed ?? [], rulesetVersion: s.rulesetVersion })),
    highSeverityAt: store.behaviorEvents
      .filter((e) => e.childId === childId && e.severity === "high" && new Date(e.occurredAt).getTime() >= eventsFrom)
      .map((e) => new Date(e.occurredAt)),
  }));
}

export async function recordRuleEffectiveness(store: MemoryStorage, weeks: WeeklyRow[], flags: NewRuleEffectivenessFlag[]) {
  const storedWeeks = new Set(store.ruleEffectivenessWeeklyList.filter((w) => w.revision === 1).map(weekKey));
  const newWeeks = weeks.filter((w) => !storedWeeks.has(weekKey(w)));
  const storedFlags = new Set(store.ruleEffectivenessFlagsList.map((f) => flagKey(f)));
  const newFlags = flags.filter((f) => !storedFlags.has(flagKey(f)));
  const now = new Date();
  store.ruleEffectivenessWeeklyList = [
    ...store.ruleEffectivenessWeeklyList,
    ...newWeeks.map((w) => ({ ...w, revision: 1, revisionReason: null, computedAt: now })),
  ];
  store.ruleEffectivenessFlagsList = [
    ...store.ruleEffectivenessFlagsList,
    ...newFlags.map(
      (f): RuleEffectivenessFlagRow => ({
        ...f,
        id: store.nextRuleEffectivenessFlagId++,
        status: "open",
        reviewedBy: null,
        decision: null,
        decidedAt: null,
        createdAt: now,
      }),
    ),
  ];
  return { locked: true, weeksInserted: newWeeks.length, flagsInserted: newFlags.length };
}

export async function listRuleEffectivenessWeeks(store: MemoryStorage): Promise<WeeklyRow[]> {
  const latest = new Map<string, (typeof store.ruleEffectivenessWeeklyList)[number]>();
  for (const w of store.ruleEffectivenessWeeklyList) {
    const prev = latest.get(weekKey(w));
    if (!prev || w.revision > prev.revision) latest.set(weekKey(w), w);
  }
  return [...latest.values()]
    .map(({ revision: _r, revisionReason: _rr, computedAt: _c, ...row }) => row)
    .sort((a, b) => weekKey(a).localeCompare(weekKey(b)));
}

export async function listRuleEffectivenessFlags(store: MemoryStorage): Promise<RuleEffectivenessFlagRow[]> {
  return [...store.ruleEffectivenessFlagsList].sort(
    (a, b) => String(b.windowEnd).localeCompare(String(a.windowEnd)) || a.ruleId.localeCompare(b.ruleId),
  );
}
