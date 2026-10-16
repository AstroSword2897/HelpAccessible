/** @vitest-environment node */
/**
 * VERIFY-2: a speak request never carries the enrollment id. The proxy exchanges the server-stored
 * id for a single-use handle on every request; an id the voice service doesn't know is discarded and
 * the request falls back to the reference sample.
 */
import { randomBytes, randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getVoiceSample: vi.fn(),
  recordSystemVoiceEvent: vi.fn(async () => undefined),
}));
vi.mock("./voiceSamples", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./voiceSamples")>()),
  getVoiceSample: mocks.getVoiceSample,
}));
vi.mock("./voiceTelemetry", () => ({ recordSystemVoiceEvent: mocks.recordSystemVoiceEvent }));

import { storage } from "./storage";
import { proxyVoiceSynthesis, proxyVoiceSynthesisStream } from "./voiceTtsProxy";

const BASE = "http://voice.test";
const TOKEN = "t".repeat(32);
const ENROLLMENT_ID = randomBytes(32).toString("hex");

type Call = { url: string; init: RequestInit };

/** Routes fetch by path: /enrollments/handle answers with `handleResponse`, synthesis with audio. */
function stubVoiceService(handleResponse: () => Response): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      if (url.endsWith("/enrollments/handle")) return handleResponse();
      return new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { "content-type": "audio/wav" } });
    }),
  );
  return calls;
}

const freshHandle = () => Response.json({ handle: randomBytes(32).toString("base64url"), expires_in: 60 });
const synthesisCalls = (calls: Call[]) => calls.filter((c) => /\/synthesize(\/stream)?$/.test(c.url));
const handleCalls = (calls: Call[]) => calls.filter((c) => c.url.endsWith("/enrollments/handle"));
const formOf = (call: Call) => call.init.body as FormData;
const tokenOf = (call: Call) => (call.init.headers as Record<string, string>)["x-auxel-service-token"];

async function enrolledChild() {
  const stamp = randomUUID();
  const user = await storage.createUser({ email: `${stamp}@example.com`, passwordHash: "h", name: "C", role: "caregiver" });
  const child = await storage.createChildProfile({
    userId: user.id,
    name: `child-${stamp}`,
    avatar: "a.png",
    theme: "calm",
    complexityLevel: 1,
    interfaceType: "hybrid",
  });
  await storage.updateChildProfile(child.id, {
    communicationBoard: { icons: {}, voice: { enrollmentStatus: "uploaded" } } as never,
  });
  await storage.setVoiceEnrollmentId(child.id, ENROLLMENT_ID);
  return child.id;
}

beforeEach(() => {
  vi.stubEnv("VOICE_TTS_SERVICE_URL", BASE);
  vi.stubEnv("VOICE_SERVICE_TOKEN", TOKEN);
  mocks.getVoiceSample.mockReset().mockResolvedValue({ buffer: Buffer.from("RIFF"), mime: "audio/wav" });
  mocks.recordSystemVoiceEvent.mockClear();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("speak requests use a single-use enrollment handle (VERIFY-2)", () => {
  it("sends the handle, never the id, with the service token on both calls", async () => {
    const childId = await enrolledChild();
    const calls = stubVoiceService(freshHandle);

    await expect(proxyVoiceSynthesis({ childId, text: "hello" })).resolves.toMatchObject({ contentType: "audio/wav" });

    const [handleCall] = handleCalls(calls);
    expect(JSON.parse(String(handleCall.init.body))).toEqual({ enrollment_id: ENROLLMENT_ID });
    expect(tokenOf(handleCall)).toBe(TOKEN);
    const [synth] = synthesisCalls(calls);
    expect(tokenOf(synth)).toBe(TOKEN);
    expect(formOf(synth).get("enrollment_handle")).toEqual(expect.any(String));
    expect(formOf(synth).has("enrollment_id")).toBe(false);
    expect(formOf(synth).has("speaker_wav")).toBe(false);
    expect([...formOf(synth).values()].map(String)).not.toContain(ENROLLMENT_ID);
  });

  it("asks for a new handle on every request, including streaming", async () => {
    const childId = await enrolledChild();
    const calls = stubVoiceService(freshHandle);

    await proxyVoiceSynthesis({ childId, text: "one" });
    await proxyVoiceSynthesisStream({ childId, text: "two" });

    expect(handleCalls(calls)).toHaveLength(2);
    const handles = synthesisCalls(calls).map((c) => formOf(c).get("enrollment_handle"));
    expect(handles).toHaveLength(2);
    expect(new Set(handles).size).toBe(2);
  });

  it("discards an id the voice service doesn't know, then falls back to the reference sample", async () => {
    const childId = await enrolledChild();
    const calls = stubVoiceService(() => new Response("unknown", { status: 404 }));

    await expect(proxyVoiceSynthesis({ childId, text: "hello" })).resolves.toMatchObject({ contentType: "audio/wav" });

    expect(await storage.getVoiceEnrollmentId(childId)).toBeNull();
    expect((await storage.getChildProfile(childId))?.communicationBoard?.voice?.enrollmentStatus).toBe("none");
    const [synth] = synthesisCalls(calls);
    expect(formOf(synth).has("speaker_wav")).toBe(true);
    expect(formOf(synth).has("enrollment_handle")).toBe(false);
    expect(mocks.recordSystemVoiceEvent).toHaveBeenCalledWith(
      storage,
      expect.objectContaining({ failureCode: "enrollment_discarded" }),
    );
  });

  it("keeps the id and falls back when the handle call fails for another reason", async () => {
    const childId = await enrolledChild();
    const calls = stubVoiceService(() => new Response("busy", { status: 503 }));

    await proxyVoiceSynthesis({ childId, text: "hello" });

    expect(await storage.getVoiceEnrollmentId(childId)).toBe(ENROLLMENT_ID);
    expect(formOf(synthesisCalls(calls)[0]).has("speaker_wav")).toBe(true);
    expect(mocks.recordSystemVoiceEvent).toHaveBeenCalledWith(
      storage,
      expect.objectContaining({ failureCode: "enrollment_handle_unavailable", statusCode: 503 }),
    );
  });

  it("makes no handle call for a child with no stored enrollment", async () => {
    const childId = await enrolledChild();
    await storage.clearVoiceEnrollmentId(childId);
    const calls = stubVoiceService(freshHandle);

    await proxyVoiceSynthesis({ childId, text: "hello" });

    expect(handleCalls(calls)).toHaveLength(0);
    expect(formOf(synthesisCalls(calls)[0]).has("speaker_wav")).toBe(true);
  });
});

describe("server-only enrollment id storage (VERIFY-2)", () => {
  it("rejects anything that isn't a 64-hex digest, so a path never reaches the voice service", async () => {
    const childId = await enrolledChild();
    for (const bad of ["../../etc/passwd", randomUUID(), ENROLLMENT_ID.toUpperCase(), `${ENROLLMENT_ID}0`, ""]) {
      await expect(storage.setVoiceEnrollmentId(childId, bad)).rejects.toThrow("Invalid voice enrollment id");
    }
    expect(await storage.getVoiceEnrollmentId(childId)).toBe(ENROLLMENT_ID);
  });
});
