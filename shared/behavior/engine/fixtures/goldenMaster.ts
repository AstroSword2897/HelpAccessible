import type { BehaviorEvent, TabletEvent } from "../../../schema";

export const FIXED_NOW = new Date("2026-05-28T12:00:00.000Z");

export function abc(
  partial: Partial<BehaviorEvent> & Pick<BehaviorEvent, "id" | "occurredAt">,
): BehaviorEvent {
  return {
    childId: 1,
    antecedent: "transition",
    behavior: "leaving seat",
    consequence: "adult redirect",
    severity: "medium",
    contextTags: [],
    notes: null,
    durationMs: null,
    createdAt: partial.occurredAt,
    ...partial,
  } as BehaviorEvent;
}

export function tablet(
  partial: Partial<TabletEvent> & Pick<TabletEvent, "id" | "occurredAt" | "eventType">,
): TabletEvent {
  return {
    childId: 1,
    clientEventId: `te-${partial.id}`,
    payload: {},
    receivedAt: partial.occurredAt,
    ...partial,
  } as TabletEvent;
}

/** Minimal empty window */
export const emptyWindow = {
  id: "empty",
  behaviorEvents: [] as BehaviorEvent[],
  tabletEvents: [] as TabletEvent[],
};

/** Escape-maintained A→B loop */
export const escapeLoopCase = {
  id: "escape_loop",
  behaviorEvents: [
    abc({ id: 1, occurredAt: new Date("2026-05-27T10:00:00Z"), antecedent: "work task", behavior: "leave table", severity: "high" }),
    abc({ id: 2, occurredAt: new Date("2026-05-26T10:00:00Z"), antecedent: "work task", behavior: "leave table", severity: "medium" }),
    abc({ id: 3, occurredAt: new Date("2026-05-25T10:00:00Z"), antecedent: "work task", behavior: "leave table", severity: "high" }),
  ],
  tabletEvents: [
    tablet({ id: 1, occurredAt: new Date("2026-05-27T11:00:00Z"), eventType: "communication_tap" }),
  ],
};

/** Severity rising — more high events in recent half */
export const severityRisingCase = {
  id: "severity_rising",
  behaviorEvents: [
    abc({ id: 10, occurredAt: new Date("2026-05-27T10:00:00Z"), severity: "high" }),
    abc({ id: 11, occurredAt: new Date("2026-05-26T10:00:00Z"), severity: "high" }),
    abc({ id: 12, occurredAt: new Date("2026-05-25T10:00:00Z"), severity: "high" }),
    abc({ id: 13, occurredAt: new Date("2026-04-20T10:00:00Z"), severity: "low" }),
    abc({ id: 14, occurredAt: new Date("2026-04-19T10:00:00Z"), severity: "low" }),
  ],
  tabletEvents: [] as TabletEvent[],
};

/** Low recovery — high ABC without follow-up taps */
export const lowRecoveryCase = {
  id: "low_recovery",
  behaviorEvents: [
    abc({ id: 20, occurredAt: new Date("2026-05-27T10:00:00Z"), severity: "high" }),
    abc({ id: 21, occurredAt: new Date("2026-05-26T10:00:00Z"), severity: "high" }),
    abc({ id: 22, occurredAt: new Date("2026-05-24T10:00:00Z"), severity: "high" }),
  ],
  tabletEvents: [] as TabletEvent[],
};

/** Engagement gap — ABC without tablet taps */
export const engagementGapCase = {
  id: "engagement_gap",
  behaviorEvents: [
    abc({ id: 30, occurredAt: new Date("2026-05-27T10:00:00Z"), severity: "medium" }),
    abc({ id: 31, occurredAt: new Date("2026-05-26T10:00:00Z"), severity: "low" }),
    abc({ id: 32, occurredAt: new Date("2026-05-25T10:00:00Z"), severity: "medium" }),
  ],
  tabletEvents: [] as TabletEvent[],
};

/** Steady engagement */
export const steadyEngagementCase = {
  id: "steady_engagement",
  behaviorEvents: [abc({ id: 40, occurredAt: new Date("2026-05-27T10:00:00Z"), severity: "low" })],
  tabletEvents: Array.from({ length: 8 }, (_, i) =>
    tablet({
      id: 40 + i,
      occurredAt: new Date(`2026-05-${20 + i}T10:00:00Z`),
      eventType: "communication_tap",
    }),
  ),
};

/** Regulation requests */
export const regulationFrequentCase = {
  id: "regulation_frequent",
  behaviorEvents: [] as BehaviorEvent[],
  tabletEvents: [
    tablet({ id: 50, occurredAt: new Date("2026-05-27T10:00:00Z"), eventType: "regulation_enter_requested" }),
    tablet({ id: 51, occurredAt: new Date("2026-05-26T10:00:00Z"), eventType: "regulation_enter_requested" }),
    tablet({ id: 52, occurredAt: new Date("2026-05-25T10:00:00Z"), eventType: "regulation_exit_requested" }),
  ],
};

/** Mixed realistic case */
export const mixedCase = {
  id: "mixed_realistic",
  behaviorEvents: [
    abc({ id: 60, occurredAt: new Date("2026-05-27T09:00:00Z"), antecedent: "noise", behavior: "cover ears", severity: "high", contextTags: ["loud"] }),
    abc({ id: 61, occurredAt: new Date("2026-05-26T09:00:00Z"), antecedent: "noise", behavior: "cover ears", severity: "medium", contextTags: ["loud"] }),
    abc({ id: 62, occurredAt: new Date("2026-05-20T09:00:00Z"), severity: "low" }),
  ],
  tabletEvents: [
    tablet({ id: 60, occurredAt: new Date("2026-05-27T09:30:00Z"), eventType: "communication_tap" }),
    tablet({ id: 61, occurredAt: new Date("2026-05-26T09:30:00Z"), eventType: "prompt_started" }),
    tablet({ id: 62, occurredAt: new Date("2026-05-25T09:30:00Z"), eventType: "prompt_completed" }),
  ],
};

/** High volume perf fixture base (200 ABC) */
export function buildPerfCase(count = 200): {
  id: string;
  behaviorEvents: BehaviorEvent[];
  tabletEvents: TabletEvent[];
} {
  const behaviorEvents: BehaviorEvent[] = [];
  const tabletEvents: TabletEvent[] = [];
  for (let i = 0; i < count; i++) {
    const day = 1 + (i % 27);
    behaviorEvents.push(
      abc({
        id: 1000 + i,
        occurredAt: new Date(`2026-05-${String(day).padStart(2, "0")}T${String(i % 24).padStart(2, "0")}:00:00Z`),
        severity: i % 5 === 0 ? "high" : "medium",
      }),
    );
    tabletEvents.push(
      tablet({
        id: 2000 + i,
        occurredAt: new Date(`2026-05-${String(day).padStart(2, "0")}T${String((i + 1) % 24).padStart(2, "0")}:00:00Z`),
        eventType: i % 3 === 0 ? "communication_tap" : "prompt_started",
      }),
    );
  }
  return { id: "perf_200x200", behaviorEvents, tabletEvents };
}

export const GOLDEN_MASTER_FIXTURES = [
  emptyWindow,
  escapeLoopCase,
  severityRisingCase,
  lowRecoveryCase,
  engagementGapCase,
  steadyEngagementCase,
  regulationFrequentCase,
  mixedCase,
];
