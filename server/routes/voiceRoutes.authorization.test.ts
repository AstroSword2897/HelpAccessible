/** @vitest-environment node */
/**
 * VOICE-1 §1 #4 and §3 test 7: the voice proxy takes a child id and trusts its callers, so every voice route
 * must refuse another family's child before anything reaches the voice service. Each route is called by a
 * caregiver for a child they do not own: the answer is the ownership refusal (not a consent or validation
 * error), and `fetch` is never called. The owner's own request is the control: it does reach the service.
 */
import { randomBytes, randomUUID } from "node:crypto";
import http from "node:http";
import type { Server } from "node:http";
import express from "express";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { server as mswServer } from "../../test/setup";
import { resetStorageForTests, storage } from "../storage";
import { registerAdaptiveRoutes } from "./registerAdaptiveRoutes";
import { registerVoiceRoutes } from "./registerVoiceRoutes";

const OWNERSHIP_REFUSAL = "Access denied: you do not own this child profile.";

type SessionUser = { id: number; email: string; name: string; role: "caregiver" };
type Answer = { status: number; body: string };

async function caregiverWithConsentedChild(): Promise<{ user: SessionUser; childId: number }> {
  const stamp = randomUUID();
  const created = await storage.createUser({ email: `${stamp}@example.com`, passwordHash: "h", name: "C", role: "caregiver" });
  const child = await storage.createChildProfile({
    userId: created.id,
    name: `child-${stamp}`,
    avatar: "a.png",
    theme: "calm",
    complexityLevel: 1,
    interfaceType: "hybrid",
  });
  await storage.updateChildProfile(child.id, {
    communicationBoard: { icons: {}, voice: { caregiverConsentAt: new Date().toISOString() } } as never,
  });
  return { user: { id: created.id, email: created.email, name: "C", role: "caregiver" }, childId: child.id };
}

async function call(user: SessionUser, method: string, path: string, body?: unknown): Promise<Answer> {
  const app = express();
  app.use(express.json({ limit: "10mb" }));
  app.use((req, _res, next) => {
    (req as express.Request & { sessionUser: SessionUser }).sessionUser = user;
    next();
  });
  registerVoiceRoutes(app);
  registerAdaptiveRoutes(app);
  const server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const { port } = server.address() as { port: number };
  const payload = body === undefined ? undefined : JSON.stringify(body);
  try {
    return await new Promise<Answer>((resolve, reject) => {
      const req = http.request(
        {
          hostname: "127.0.0.1",
          port,
          path,
          method,
          headers: payload ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) } : {},
        },
        (res) => {
          let text = "";
          res.on("data", (chunk) => (text += chunk));
          res.on("end", () => resolve({ status: res.statusCode ?? 0, body: text }));
        },
      );
      req.on("error", reject);
      req.end(payload);
    });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

const clip = () => ({ audioBase64: randomBytes(4096).toString("base64"), mimeType: "audio/wav" });

/** Every voice route that names a child, as [label, method, path, body] for that child. */
const VOICE_ROUTES: [string, string, (childId: number) => string, (childId: number) => unknown][] = [
  ["speak", "POST", () => "/api/voice/speak", (childId) => ({ childId, text: "hello" })],
  ["speak stream", "POST", () => "/api/voice/speak/stream", (childId) => ({ childId, text: "hello" })],
  ["enroll", "POST", () => "/api/communication/voice-enroll", (childId) => ({ childId, clips: [clip()] })],
  ["upload sample", "POST", () => "/api/communication/voice-sample", (childId) => ({ childId, ...clip() })],
  ["read sample", "GET", (childId) => `/api/communication/voice-sample?childId=${childId}`, () => undefined],
  ["remove sample", "DELETE", (childId) => `/api/communication/voice-sample?childId=${childId}`, () => undefined],
];

describe("voice routes refuse another family's child before reaching the voice service (VOICE-1)", () => {
  const fetchSpy = vi.fn(async () => new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { "content-type": "audio/wav" } }));

  beforeAll(() => mswServer.close());
  afterAll(() => mswServer.listen({ onUnhandledRequest: "error" }));

  beforeEach(() => {
    resetStorageForTests();
    fetchSpy.mockClear();
    vi.stubGlobal("fetch", fetchSpy);
    vi.stubEnv("VOICE_TTS_SERVICE_URL", "http://voice.test");
    vi.stubEnv("VOICE_SERVICE_TOKEN", "t".repeat(32));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it.each(VOICE_ROUTES)("%s: 403 for another family's child, and no call to the voice service", async (_label, method, path, body) => {
    const intruder = await caregiverWithConsentedChild();
    const victim = await caregiverWithConsentedChild();

    const answer = await call(intruder.user, method, path(victim.childId), body(victim.childId));

    expect(answer.status).toBe(403);
    expect(JSON.parse(answer.body)).toEqual({ message: OWNERSHIP_REFUSAL });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("control: the owner's own speak request does reach the voice service", async () => {
    const owner = await caregiverWithConsentedChild();
    vi.spyOn(await import("../voiceSamples"), "getVoiceSample").mockResolvedValue({ buffer: Buffer.from("RIFF"), mime: "audio/wav" });

    const answer = await call(owner.user, "POST", "/api/voice/speak", { childId: owner.childId, text: "hello" });

    expect(answer.status).toBe(200);
    expect(fetchSpy).toHaveBeenCalled();
  });
});
