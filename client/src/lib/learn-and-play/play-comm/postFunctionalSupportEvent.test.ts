import { describe, expect, it, vi } from "vitest";
import { objectHasBannedPlayCommField } from "@shared/learn-and-play/play-comm";
import { postFunctionalSupportEvent } from "./postFunctionalSupportEvent";

describe("postFunctionalSupportEvent", () => {
  it("POSTs a valid event and never includes banned scoring fields", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 201 });
    vi.stubGlobal("fetch", fetchMock);

    const event = {
      eventType: "functional_support_requested" as const,
      childId: "1",
      sessionId: "s",
      responseId: "quiet",
      modality: "direct_touch" as const,
      initiatedBy: "child" as const,
      timestamp: "2026-08-23T00:00:00.000Z",
    };
    await postFunctionalSupportEvent(event);

    expect(fetchMock.mock.calls[0][0]).toBe("/api/play-comm/events/functional-support");
    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    expect(body).toMatchObject(event);
    expect(objectHasBannedPlayCommField(body)).toBeNull();
    vi.unstubAllGlobals();
  });
});
