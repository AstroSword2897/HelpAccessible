import { describe, expect, it } from "vitest";
import { api } from "./routes";

describe("api.tabletEvents.ingest input", () => {
  it("accepts ISO string occurredAt from JSON bodies", () => {
    const parsed = api.tabletEvents.ingest.input.parse({
      childId: 1,
      events: [
        {
          clientEventId: "evt-1",
          eventType: "communication_tap",
          payload: { intent: "want" },
          occurredAt: "2026-06-11T17:04:24.598Z",
        },
      ],
    });
    expect(parsed.events[0].occurredAt).toBeInstanceOf(Date);
    expect(parsed.events[0].occurredAt.toISOString()).toBe("2026-06-11T17:04:24.598Z");
  });
});
