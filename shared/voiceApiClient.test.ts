import { describe, expect, it, vi } from "vitest";
import { VoiceApiClient, VoiceApiError } from "./voiceApiClient";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("VoiceApiClient", () => {
  it("authenticates every request with the configured bearer token", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ ok: true }));
    const client = new VoiceApiClient("http://voice-api:8090", "service-token", fetchMock);

    await client.recordSystemEvent({
      component: "node_proxy",
      eventType: "request_completed",
      provider: "server",
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "http://voice-api:8090/internal/telemetry/system-events",
      expect.objectContaining({
        method: "POST",
        headers: { authorization: "Bearer service-token", "content-type": "application/json" },
      }),
    );
  });

  it("returns null for a missing sample instead of throwing", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 404 }));
    const client = new VoiceApiClient("http://voice-api:8090", "token", fetchMock);

    await expect(client.getSample(42)).resolves.toBeNull();
  });

  it("returns sample bytes and content type on success", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "audio/webm" } }),
    );
    const client = new VoiceApiClient("http://voice-api:8090", "token", fetchMock);

    const sample = await client.getSample(42);
    expect(sample?.mime).toBe("audio/webm");
    expect(Array.from(sample!.buffer)).toEqual([1, 2, 3]);
  });

  it("returns false for deleting a pronunciation override that doesn't exist", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 404 }));
    const client = new VoiceApiClient("http://voice-api:8090", "token", fetchMock);

    await expect(client.deletePronunciationOverride(1, 2)).resolves.toBe(false);
  });

  it("throws VoiceApiError with the bounded response body on other failures", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response("service unavailable", { status: 503 }),
    );
    const client = new VoiceApiClient("http://voice-api:8090", "token", fetchMock);

    await expect(
      client.recordUsageEvent({ childId: 1, eventType: "tts_requested", provider: "browser" }),
    ).rejects.toEqual(
      expect.objectContaining<Partial<VoiceApiError>>({
        name: "VoiceApiError",
        status: 503,
        path: "/internal/telemetry/usage-events",
      }),
    );
  });

  it("passes childId as a query parameter when listing overrides", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse([]));
    const client = new VoiceApiClient("http://voice-api:8090", "token", fetchMock);

    await client.listPronunciationOverrides(7);
    expect(fetchMock).toHaveBeenCalledWith(
      "http://voice-api:8090/internal/pronunciation-overrides?childId=7",
      expect.anything(),
    );
  });
});
