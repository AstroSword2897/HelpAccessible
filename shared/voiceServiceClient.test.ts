import { describe, expect, it, vi } from "vitest";
import {
  VoiceServiceClient,
  VoiceServiceError,
  type VoiceSynthesisInput,
} from "./voiceServiceClient";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("VoiceServiceClient", () => {
  it("validates health and warmup responses", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonResponse({
          ok: true,
          service: "auxel-voice",
          version: "0.3.0",
          device: "mps",
          cuda: false,
          mps: true,
          model_loaded: true,
          active_device: "mps",
        }),
      )
      .mockResolvedValueOnce(jsonResponse({ ok: true, model_loaded: true, device: "mps" }));
    const client = new VoiceServiceClient("http://voice:8080/", fetchMock);

    await expect(client.health()).resolves.toMatchObject({ service: "auxel-voice" });
    await expect(client.warmup()).resolves.toMatchObject({ model_loaded: true });
    expect(fetchMock).toHaveBeenNthCalledWith(1, "http://voice:8080/health", undefined);
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "http://voice:8080/warmup",
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("encodes enrollment and synthesis multipart fields", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ enrollment_id: "enrollment-1" }))
      .mockResolvedValueOnce(
        new Response(new Uint8Array([82, 73, 70, 70]), {
          headers: { "content-type": "audio/wav" },
        }),
      );
    const client = new VoiceServiceClient("http://voice:8080", fetchMock);
    const clip = new Blob([new Uint8Array([1, 2, 3])], { type: "audio/wav" });

    await expect(client.enroll([{ audio: clip, filename: "reference.wav" }])).resolves.toEqual({
      enrollment_id: "enrollment-1",
    });
    const input: VoiceSynthesisInput = {
      text: "  Hello  ",
      enrollmentId: "enrollment-1",
      prosody: { speed: 1.1, topK: 40, emotion: "warm" },
    };
    await expect(client.synthesize(input)).resolves.toMatchObject({ contentType: "audio/wav" });

    const enrollmentForm = fetchMock.mock.calls[0]?.[1]?.body as FormData;
    const synthesis = fetchMock.mock.calls[1]?.[1]?.body as FormData;
    expect(enrollmentForm.getAll("speaker_wav")).toHaveLength(1);
    expect(synthesis.get("text")).toBe("Hello");
    expect(synthesis.get("enrollment_id")).toBe("enrollment-1");
    expect(synthesis.get("speed")).toBe("1.1");
    expect(synthesis.get("top_k")).toBe("40");
    expect(synthesis.get("emotion")).toBe("warm");
  });

  it("returns the streaming body without buffering it", async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("AUX1"));
        controller.close();
      },
    });
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(stream, { headers: { "content-type": "application/octet-stream" } }),
    );
    const client = new VoiceServiceClient("http://voice:8080", fetchMock);

    const result = await client.synthesizeStream({
      text: "Hello",
      enrollmentId: "enrollment-1",
    });

    expect(result.body).toBe(stream);
    expect(result.contentType).toBe("application/octet-stream");
  });

  it("merges extraHeaders into every request without disturbing caller headers", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ ok: true, model_loaded: true, device: "mps" }))
      .mockResolvedValueOnce(jsonResponse({ enrollment_id: "enrollment-1" }));
    const client = new VoiceServiceClient("http://voice-api:8090", fetchMock, {
      authorization: "Bearer service-token",
    });

    await client.warmup();
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "http://voice-api:8090/warmup",
      expect.objectContaining({
        method: "POST",
        headers: { authorization: "Bearer service-token" },
      }),
    );

    const clip = new Blob([new Uint8Array([1, 2, 3])], { type: "audio/wav" });
    await client.enroll([{ audio: clip, filename: "reference.wav" }]);
    const enrollInit = fetchMock.mock.calls[1]?.[1];
    expect(enrollInit?.headers).toEqual({ authorization: "Bearer service-token" });
    expect(enrollInit?.body).toBeInstanceOf(FormData);
  });

  it("turns bounded upstream errors into typed failures", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(jsonResponse({ detail: "Model unavailable" }, 503));
    const client = new VoiceServiceClient("http://voice:8080", fetchMock);

    await expect(client.warmup()).rejects.toEqual(
      expect.objectContaining<Partial<VoiceServiceError>>({
        name: "VoiceServiceError",
        message: "Model unavailable",
        status: 503,
        path: "/warmup",
      }),
    );
  });
});
