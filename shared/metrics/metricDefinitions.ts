/**
 * Consolidation package 5 (docs/behavior/REPORTING_AND_REVIEW.md §1.1, finding F-05): each metric that a caregiver or
 * clinician page shows is defined once here: what counts, where it comes from, and what a missing record means. Pages
 * stay separate; they share these definitions and the selectors below.
 */

export type MetricCounts = "events" | "episodes" | "completions";
export type MetricSourceKind = "child_tablet" | "caregiver_logged" | "system";

export interface MetricDefinition {
  label: string;
  counts: MetricCounts;
  source: MetricSourceKind;
  kind: "descriptive";
  /** Which records count. */
  inclusion: string;
  /** How each record is counted, in a caregiver's words. */
  countsNote: string;
  /** What a missing record means: always "not recorded", never "did not happen". */
  missingData: string;
}

const NOT_RECORDED = "This counts what was recorded, not everything that happened.";
const NOT_LOGGED = "This counts what you logged, not everything that happened.";

export const METRIC_DEFINITIONS = {
  talk_uses: {
    label: "Talk uses",
    counts: "events",
    source: "child_tablet",
    kind: "descriptive",
    inclusion: "Each communication tap on the child's tablet (session log eventType 'communication'), from the daily counts.",
    countsNote: "each tap counted",
    missingData: NOT_RECORDED,
  },
  hard_moments_logged: {
    label: "Hard moments logged",
    counts: "events",
    source: "caregiver_logged",
    kind: "descriptive",
    inclusion: "ABC entries a caregiver logged, by when they happened; high intensity is the entry's severity.",
    countsNote: "each entry counted",
    missingData: NOT_LOGGED,
  },
  hard_moments_said: {
    label: "Hard moments said on the tablet",
    counts: "events",
    source: "child_tablet",
    kind: "descriptive",
    inclusion: "Tablet events of type 'distress_reported'.",
    countsNote: "each one counted",
    missingData: NOT_RECORDED,
  },
  calm_breaks: {
    label: "Calm breaks",
    counts: "episodes",
    source: "child_tablet",
    kind: "descriptive",
    inclusion: "Tablet events of type 'regulation_enter_requested' only, so one break counts once.",
    countsNote: "one per break",
    missingData: NOT_RECORDED,
  },
  support_requests: {
    label: "Requests for support",
    counts: "events",
    source: "child_tablet",
    kind: "descriptive",
    inclusion: "Tablet events of type help_requested, break_requested, more_time_requested and stop_requested.",
    countsNote: "each request counted",
    missingData: NOT_RECORDED,
  },
  lesson_actions: {
    label: "Lesson actions",
    counts: "events",
    source: "child_tablet",
    kind: "descriptive",
    inclusion: "Session log events of type prompt_started or prompt_response.",
    countsNote: "each action counted",
    missingData: NOT_RECORDED,
  },
  ideas_done: {
    label: "Ideas marked done",
    counts: "completions",
    source: "caregiver_logged",
    kind: "descriptive",
    inclusion: "Done marks on suggested ideas, against the ideas suggested in the same window.",
    countsNote: "a Done is an attempt, not a result",
    missingData: NOT_LOGGED,
  },
} as const satisfies Record<string, MetricDefinition>;

export type MetricId = keyof typeof METRIC_DEFINITIONS;

export const METRIC_SOURCE_LABELS: Readonly<Record<MetricSourceKind, string>> = {
  child_tablet: "From the child's tablet",
  caregiver_logged: "From moments you logged",
  system: "Recorded by AuXel",
};

/** "Source · window · how it counts", the line every page shows beside a number. */
export function metricSourceLine(id: MetricId, windowLabel: string): string {
  const def: MetricDefinition = METRIC_DEFINITIONS[id];
  return `${METRIC_SOURCE_LABELS[def.source]} · ${windowLabel} · ${def.countsNote}`;
}

function localDayKey(date: Date): string {
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${m}-${d}`;
}

/** Sum of daily counts (`day` = local YYYY-MM-DD) over the last `windowDays` days, today being day 1. */
export function sumDailyCountsInWindow(
  days: ReadonlyArray<{ day: string; count: number }>,
  windowDays: number,
  today: Date = new Date(),
): number {
  const last = localDayKey(today);
  // Calendar arithmetic, not milliseconds, so a daylight-saving change never shifts the window by a day.
  const first = localDayKey(new Date(today.getFullYear(), today.getMonth(), today.getDate() - (windowDays - 1)));
  return days
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d.day) && d.day >= first && d.day <= last)
    .reduce((sum, d) => sum + d.count, 0);
}
