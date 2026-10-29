/** @vitest-environment node */
import { randomBytes, randomInt, randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const recordVoiceEnrollmentRequest = vi.hoisted(() => vi.fn());
vi.mock("./observability/metrics", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./observability/metrics")>()),
  recordVoiceEnrollmentRequest,
}));
vi.mock("./voiceTelemetry", () => ({ recordSystemVoiceEvent: vi.fn(async () => undefined) }));

import { proxyVoiceEnroll } from "./voiceTtsProxy";

const enrollArgs = () => ({
  childId: randomInt(1, 1_000_000),
  clips: [{
    audioBase64: randomBytes(2048).toString("base64"),
    mimeType: "audio/wav" as const,
    transcript: "The quick brown fox jumps over the lazy dog.",
  }],
});

function respondWith(response: Response | Error) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      if (response instanceof Error) throw response;
      return response;
    }),
  );
}

beforeEach(() => {
  recordVoiceEnrollmentRequest.mockClear();
  vi.stubEnv("VOICE_TTS_SERVICE_URL", "http://127.0.0.1:1");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("proxyVoiceEnroll records one enrollment outcome per request (AUX-60)", () => {
  it("records nothing on an enrollment id: the route records success once the sample and profile are saved", async () => {
    const enrollmentId = randomBytes(32).toString("hex"); // the service returns a sha256 hex digest
    respondWith(Response.json({ enrollment_id: enrollmentId }));

    await expect(proxyVoiceEnroll(enrollArgs())).resolves.toMatchObject({ enrollmentId });
    expect(recordVoiceEnrollmentRequest).not.toHaveBeenCalled();
  });

  it("bad_response when the service returns an enrollment id that isn't a 64-hex digest (VERIFY-2)", async () => {
    for (const enrollmentId of [randomUUID(), "../../../../tmp/evil"]) {
      recordVoiceEnrollmentRequest.mockClear();
      respondWith(Response.json({ enrollment_id: enrollmentId }));
      await expect(proxyVoiceEnroll(enrollArgs())).resolves.toMatchObject({ status: 502 });
      expect(recordVoiceEnrollmentRequest.mock.calls).toEqual([["bad_response"]]);
    }
  });

  it("not_configured when VOICE_TTS_SERVICE_URL is unset", async () => {
    vi.stubEnv("VOICE_TTS_SERVICE_URL", "");

    await expect(proxyVoiceEnroll(enrollArgs())).resolves.toMatchObject({ status: 503 });
    expect(recordVoiceEnrollmentRequest.mock.calls).toEqual([["not_configured"]]);
  });

  it("unreachable when the request never reaches the voice service", async () => {
    respondWith(new TypeError("fetch failed"));

    await expect(proxyVoiceEnroll(enrollArgs())).resolves.toMatchObject({ status: 502 });
    expect(recordVoiceEnrollmentRequest.mock.calls).toEqual([["unreachable"]]);
  });

  it("upstream_client_error for a 4xx, such as a clip that is too short", async () => {
    respondWith(new Response("Speaker audio too short", { status: 400 }));

    await expect(proxyVoiceEnroll(enrollArgs())).resolves.toMatchObject({ status: 400 });
    expect(recordVoiceEnrollmentRequest.mock.calls).toEqual([["upstream_client_error"]]);
  });

  it("upstream_server_error for a 5xx", async () => {
    respondWith(new Response("Enrollment failed while encoding voice samples", { status: 500 }));

    await expect(proxyVoiceEnroll(enrollArgs())).resolves.toMatchObject({ status: 500 });
    expect(recordVoiceEnrollmentRequest.mock.calls).toEqual([["upstream_server_error"]]);
  });

  it("bad_response for a 2xx without an enrollment id", async () => {
    respondWith(Response.json({ unexpected: true }));

    await expect(proxyVoiceEnroll(enrollArgs())).resolves.toMatchObject({ status: 502 });
    expect(recordVoiceEnrollmentRequest.mock.calls).toEqual([["bad_response"]]);
  });

  it("bad_response for a 2xx whose body is not JSON, instead of an unrecorded 500 (PR #189 review)", async () => {
    respondWith(new Response("{\"enrollment_id\": \"trunc", { status: 200, headers: { "Content-Type": "application/json" } }));

    await expect(proxyVoiceEnroll(enrollArgs())).resolves.toMatchObject({ status: 502 });
    expect(recordVoiceEnrollmentRequest.mock.calls).toEqual([["bad_response"]]);
  });
});
