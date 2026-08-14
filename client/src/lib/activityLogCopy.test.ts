import { describe, expect, it } from "vitest";
import {
  describeSessionLog,
  formatResponseTime,
  formatTabletEvent,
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
