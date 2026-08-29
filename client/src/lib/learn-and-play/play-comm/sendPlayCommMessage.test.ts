import { describe, expect, it, vi } from "vitest";
import type { MessageSegment } from "@shared/learn-and-play/play-comm";
import { sendPlayCommMessage } from "./sendPlayCommMessage";

function childSegment(overrides?: Partial<MessageSegment>): MessageSegment {
  return {
    id: "typed:1",
    modality: "typed",
    content: "hello",
    author: "child",
    status: "confirmed",
    capturedAt: "2026-08-27T00:00:00.000Z",
    ...overrides,
  };
}

describe("sendPlayCommMessage", () => {
  it("returns needs_confirmation without posting when no child-confirmed segment", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const result = await sendPlayCommMessage({
      childId: 76,
      sessionId: "s",
      segments: [childSegment({ status: "unconfirmed" })],
    });
    expect(result).toBe("needs_confirmation");
    expect(fetchMock).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("POSTs draft then send and returns sent", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 201,
        json: async () => ({ id: "msg-1" }),
      })
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ id: "msg-1", status: "sent" }) });
    vi.stubGlobal("fetch", fetchMock);

    const result = await sendPlayCommMessage({
      childId: 76,
      sessionId: "s",
      segments: [childSegment()],
    });
    expect(result).toBe("sent");
    expect(fetchMock.mock.calls[0][0]).toBe("/api/play-comm/messages/draft");
    expect(fetchMock.mock.calls[1][0]).toBe("/api/play-comm/messages/msg-1/send");
    vi.unstubAllGlobals();
  });

  it("maps send 409 to needs_confirmation", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 201,
        json: async () => ({ id: "msg-empty" }),
      })
      .mockResolvedValueOnce({ ok: false, status: 409, json: async () => ({ code: "SEND_REQUIRES_CHILD_CONFIRMATION" }) });
    vi.stubGlobal("fetch", fetchMock);

    const result = await sendPlayCommMessage({
      childId: 76,
      sessionId: "s",
      segments: [childSegment()],
    });
    expect(result).toBe("needs_confirmation");
    vi.unstubAllGlobals();
  });
});
