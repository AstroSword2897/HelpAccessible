import { describe, expect, it } from "vitest";
import {
  describeSessionLog,
  formatResponseTime,
  formatTabletEvent,
  recentSupportRequests,
  calmBreakSentence,
  countByWeek,
  hardMomentsSentence,
  supportSentence,
  talkSentence,
  tabletHardMomentsSentence,
  labelForOutcome,
  labelForSessionEventType,
  matchesActivityFamily,
  sessionEventFamily,
} from "./activityLogCopy";

describe("activityLogCopy", () => {
  it("maps session event types to caregiver labels", () => {
    expect(labelForSessionEventType("communication")).toBe("Said something on Talk");
    expect(labelForSessionEventType("prompt_started")).toBe("Started a Learn lesson");
    expect(labelForSessionEventType("prompt_response")).toBe("Answered a Learn question");
    expect(labelForSessionEventType("game_started")).toBe("Started a Play activity");
    expect(labelForSessionEventType("prompt_started")).not.toMatch(/prompt_started/);
  });

  it("classifies activity families for filters", () => {
    expect(sessionEventFamily("communication")).toBe("talk");
    expect(sessionEventFamily("prompt_response")).toBe("learn");
    expect(sessionEventFamily("game_completed")).toBe("play");
    expect(matchesActivityFamily("prompt_started", "learn")).toBe(true);
    expect(matchesActivityFamily("communication", "learn")).toBe(false);
    expect(matchesActivityFamily("game_started", "all")).toBe(true);
  });

  it("describes session logs with supporting details", () => {
    expect(
      describeSessionLog({
        eventType: "prompt_response",
        details: "Where is the cup? -> on the table",
      }),
    ).toEqual({
      title: "Answered a Learn question",
      subtitle: "Where is the cup? -> on the table",
    });
  });

  it("prefers structured payload over details when present", () => {
    expect(
      describeSessionLog({
        eventType: "prompt_response",
        details: "legacy free text",
        payload: {
          v: 1,
          promptText: "Where is the cup?",
          selectedAnswer: "on the table",
        },
      }),
    ).toEqual({
      title: "Answered a Learn question",
      subtitle: "Where is the cup? → on the table",
    });
  });

  it("formats response time and outcomes", () => {
    expect(formatResponseTime(850)).toBe("850ms to respond");
    expect(formatResponseTime(1200)).toBe("1.2s to respond");
    expect(formatResponseTime(null)).toBeNull();
    expect(labelForOutcome(true)).toBe("Got it right");
    expect(labelForOutcome(false)).toBe("Needs more practice");
    expect(labelForOutcome(null)).toBe("No score");
  });

  it("formats tablet communication taps with board context", () => {
    const formatted = formatTabletEvent({
      eventType: "communication_tap",
      payload: {
        boardId: "feelings",
        text: "I feel happy",
        kind: "phrase",
      },
    });
    expect(formatted.label).toBe("Talk board tap");
    expect(formatted.description).toMatch(/I feel happy/);
  });

  it("formats tablet mode switches in plain language", () => {
    expect(
      formatTabletEvent({
        eventType: "mode_switch",
        payload: { mode: "prompts" },
      }).description,
    ).toBe("Switched to Learn");
  });
});

describe("recentSupportRequests (V1-3 §7: the caregiver sees what the child asked for)", () => {
  const now = new Date("2026-10-22T18:00:00.000Z");
  const at = (hoursAgo: number) => new Date(now.getTime() - hoursAgo * 3600_000).toISOString();

  it("lists the last 24 hours of support requests in words, newest first", () => {
    const events = [
      { eventType: "help_requested", occurredAt: at(5) },
      { eventType: "break_requested", occurredAt: at(1) },
      { eventType: "more_time_requested", occurredAt: at(2) },
      { eventType: "stop_requested", occurredAt: at(3) },
    ];
    expect(recentSupportRequests(events, now).map((r) => r.label)).toEqual([
      "Asked for a break",
      "Asked for more time",
      "Said stop",
      "Asked for help",
    ]);
  });

  it("leaves out older requests, ordinary taps and calm-mode bookkeeping", () => {
    const events = [
      { eventType: "help_requested", occurredAt: at(25) },
      { eventType: "communication_tap", occurredAt: at(1) },
      { eventType: "regulation_enter_requested", occurredAt: at(1) },
    ];
    expect(recentSupportRequests(events, now)).toEqual([]);
  });
});

// Child Progress page (owner decision 2026-10-27): one plain sentence per area, this week against last week.
describe("progress sentences", () => {
  const weeks = [
    { weekStart: "2026-10-06", weekEnd: "2026-10-13" },
    { weekStart: "2026-10-13", weekEnd: "2026-10-20" },
    { weekStart: "2026-10-20", weekEnd: "2026-10-27" },
  ];

  it("counts items into the outcome weeks by calendar day, ignoring anything outside them", () => {
    const items = [
      { day: "2026-10-06", n: 2 }, // first day of week 1
      { day: "2026-10-12", n: 1 },
      { day: "2026-10-13", n: 4 }, // weekEnd is exclusive: week 2
      { day: "2026-10-26", n: 3 },
      { day: "2026-10-27", n: 5 }, // today: the newest week ends now, so its end day counts
      { day: "2026-10-28", n: 9 }, // after the last week
      { day: "2026-10-01", n: 9 }, // before the first week
    ];
    expect(countByWeek(items, weeks, (i) => i.day, (i) => i.n)).toEqual([3, 4, 8]);
    expect(countByWeek([{ at: "2026-10-27T23:30:00.000Z" }], weeks, (i) => i.at)).toEqual([0, 0, 1]);
    expect(countByWeek([{ at: "2026-10-21T15:00:00.000Z" }], weeks, (i) => i.at)).toEqual([0, 0, 1]);
  });

  it("Talk: up, down, same, first use, and none", () => {
    expect(talkSentence("Mia", 34, 21)).toBe("Mia used Talk 34 times this week, up from 21 last week.");
    expect(talkSentence("Mia", 5, 9)).toBe("Mia used Talk 5 times this week, down from 9 last week.");
    expect(talkSentence("Mia", 1, 1)).toBe("Mia used Talk 1 time this week, the same as last week.");
    expect(talkSentence("Mia", 4, 0)).toBe("Mia used Talk 4 times this week. Last week there were none.");
    expect(talkSentence("Mia", 0, 0)).toBe("Mia hasn't used Talk in the last two weeks.");
  });

  it("hard moments: the change, how many were high intensity, and none", () => {
    expect(hardMomentsSentence(3, 6, 1)).toBe(
      "You logged 3 hard moments this week, down from 6 last week. 1 of them was high intensity.",
    );
    expect(hardMomentsSentence(1, 0, 0)).toBe("You logged 1 hard moment this week. Last week there were none.");
    expect(hardMomentsSentence(2, 2, 2)).toBe(
      "You logged 2 hard moments this week, the same as last week. 2 of them were high intensity.",
    );
    expect(hardMomentsSentence(0, 0, 0)).toBe("You haven't logged any hard moments in the last two weeks.");
  });

  it("calm breaks", () => {
    expect(calmBreakSentence("Mia", 2, 5)).toBe("Mia used the calm break 2 times this week, down from 5 last week.");
    expect(calmBreakSentence("Mia", 0, 0)).toBe("Mia hasn't used the calm break in the last two weeks.");
  });

  it("asking for support: each kind with its count, most first; and none", () => {
    expect(
      supportSentence("Mia", { help_requested: 2, break_requested: 5, more_time_requested: 0, stop_requested: 1 }),
    ).toBe("This week Mia asked for a break 5 times, asked for help 2 times, and said stop 1 time.");
    expect(supportSentence("Mia", { help_requested: 1 })).toBe("This week Mia asked for help 1 time.");
    expect(supportSentence("Mia", {})).toBe("This week Mia didn't ask for help, a break, or more time on the tablet.");
  });
});

// 2026-10-28: what the child reports on the board counts as a hard moment, shown beside the caregiver's logs.
describe("hard moments the child reported on the tablet", () => {
  it("are listed in 'From the tablet' in plain words", () => {
    const now = new Date("2026-10-22T18:00:00.000Z");
    const rows = recentSupportRequests([{ eventType: "distress_reported", occurredAt: "2026-10-22T17:00:00.000Z" }], now);
    expect(rows.map((r) => r.label)).toEqual(["Said they were upset or hurting"]);
  });

  it("get a sentence comparing this week with last", () => {
    expect(tabletHardMomentsSentence("Mia", 3, 1)).toBe(
      "On the tablet, Mia said they were upset or hurting 3 times this week, up from 1 last week.",
    );
    expect(tabletHardMomentsSentence("Mia", 0, 0)).toBe(
      "On the tablet, Mia hasn't said they were upset or hurting in the last two weeks.",
    );
  });
});
