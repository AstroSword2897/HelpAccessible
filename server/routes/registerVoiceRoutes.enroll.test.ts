/** @vitest-environment node */
import { randomBytes, randomUUID } from "node:crypto";
import http from "node:http";
import type { Server } from "node:http";
import express from "express";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { server as mswServer } from "../../test/setup";

const mocks = vi.hoisted(() => ({
  proxyVoiceEnroll: vi.fn(),
  storeVoiceSample: vi.fn(),
  recordVoiceEnrollmentRequest: vi.fn(),
}));
vi.mock("../voiceTtsProxy", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../voiceTtsProxy")>()),
  proxyVoiceEnroll: mocks.proxyVoiceEnroll,
}));
vi.mock("../voiceSamples", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../voiceSamples")>()),
  storeVoiceSample: mocks.storeVoiceSample,
}));
vi.mock("../observability/metrics", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../observability/metrics")>()),
  recordVoiceEnrollmentRequest: mocks.recordVoiceEnrollmentRequest,
}));

import { resetStorageForTests, storage } from "../storage";
import { registerVoiceRoutes } from "./registerVoiceRoutes";

const ENROLLMENT_ID = "0123456789abcdef".repeat(4);

async function caregiverWithConsentedChild() {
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
    communicationBoard: { icons: {}, voice: { caregiverConsentAt: new Date().toISOString() } } as never,
  });
  return { user, childId: child.id };
}

/** Body of the most recent enroll response, to check what reaches the browser. */
let lastEnrollBody = "";

async function postEnroll(sessionUser: { id: number; email: string; name: string }, body: unknown) {
  const app = express();
  app.use(express.json({ limit: "10mb" }));
  app.use((req, _res, next) => {
    (req as express.Request & { sessionUser: typeof sessionUser }).sessionUser = sessionUser;
    next();
  });
  registerVoiceRoutes(app);
  const server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const { port } = server.address() as { port: number };
  try {
    return await new Promise<number>((resolve, reject) => {
      const payload = JSON.stringify(body);
      const req = http.request(
        { hostname: "127.0.0.1", port, path: "/api/communication/voice-enroll", method: "POST",
          headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) } },
        (res) => {
          let text = "";
          res.on("data", (chunk) => (text += chunk));
          res.on("end", () => {
            lastEnrollBody = text;
            resolve(res.statusCode ?? 0);
          });
        },
      );
      req.on("error", reject);
      req.end(payload);
    });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

const enrollBody = (childId: number) => ({
  childId,
  clips: [{
    audioBase64: randomBytes(4096).toString("base64"),
    mimeType: "audio/wav",
    transcript: "The quick brown fox jumps over the lazy dog.",
  }],
});

describe("voice enrollment route records the final enrollment outcome (PR #189 review)", () => {
  beforeAll(() => mswServer.close());
  afterAll(() => mswServer.listen({ onUnhandledRequest: "error" }));

  beforeEach(() => {
    resetStorageForTests();
    vi.restoreAllMocks();
    Object.values(mocks).forEach((fn) => fn.mockReset());
    // The voice service names enrollments by sha256 hex digest.
    mocks.proxyVoiceEnroll.mockResolvedValue({ enrollmentId: ENROLLMENT_ID, clipCount: 1 });
    mocks.storeVoiceSample.mockResolvedValue(undefined);
  });

  it("records success only after the sample is stored and the profile updated", async () => {
    const { user, childId } = await caregiverWithConsentedChild();

    const status = await postEnroll(user, enrollBody(childId));

    expect(status).toBe(200);
    expect(mocks.storeVoiceSample).toHaveBeenCalledTimes(1);
    expect(mocks.recordVoiceEnrollmentRequest.mock.calls).toEqual([["success"]]);
    expect((await storage.getChildProfile(childId))?.communicationBoard?.voice?.enrollmentStatus).toBe("uploaded");
  });

  it("keeps the enrollment id on the server: stored, but never in the response or the board (VERIFY-2)", async () => {
    const { user, childId } = await caregiverWithConsentedChild();

    expect(await postEnroll(user, enrollBody(childId))).toBe(200);

    expect(JSON.parse(lastEnrollBody)).toEqual({ clipCount: 1, enrollmentStatus: "uploaded" });
    expect(lastEnrollBody).not.toContain(ENROLLMENT_ID);
    expect(await storage.getVoiceEnrollmentId(childId)).toBe(ENROLLMENT_ID);
    expect(JSON.stringify((await storage.getChildProfile(childId))?.communicationBoard)).not.toContain(ENROLLMENT_ID);
  });

  it("records save_failed, not success, when storing the sample fails", async () => {
    const { user, childId } = await caregiverWithConsentedChild();
    mocks.storeVoiceSample.mockRejectedValue(new Error("object store unavailable"));

    const status = await postEnroll(user, enrollBody(childId));

    expect(status).toBe(500);
    expect(mocks.recordVoiceEnrollmentRequest.mock.calls).toEqual([["save_failed"]]);
  });

  it("records save_failed when updating the child profile fails", async () => {
    const { user, childId } = await caregiverWithConsentedChild();
    const realUpdate = storage.updateChildProfile.bind(storage);
    vi.spyOn(storage, "updateChildProfile").mockImplementation(async (id, patch) => {
      if ((patch as { communicationBoard?: { voice?: { enrollmentStatus?: string } } }).communicationBoard?.voice?.enrollmentStatus === "uploaded") {
        throw new Error("database unavailable");
      }
      return realUpdate(id, patch);
    });

    const status = await postEnroll(user, enrollBody(childId));

    expect(status).toBe(500);
    expect(mocks.recordVoiceEnrollmentRequest.mock.calls).toEqual([["save_failed"]]);
  });

  it("answers 200 and counts one success when only the usage-event write fails after the enrollment is saved", async () => {
    const { user, childId } = await caregiverWithConsentedChild();
    vi.spyOn(storage, "createVoiceUsageEvent").mockRejectedValue(new Error("database unavailable"));

    const status = await postEnroll(user, enrollBody(childId));

    // The sample and profile are saved, so the enrollment happened: response and counter both say so.
    expect(status).toBe(200);
    expect(mocks.recordVoiceEnrollmentRequest.mock.calls).toEqual([["success"]]);
    expect((await storage.getChildProfile(childId))?.communicationBoard?.voice?.enrollmentStatus).toBe("uploaded");
  });

  it("adds no outcome of its own when the proxy already failed (the proxy records it)", async () => {
    const { user, childId } = await caregiverWithConsentedChild();
    mocks.proxyVoiceEnroll.mockResolvedValue({ error: "Voice service returned 503", status: 503 });

    const status = await postEnroll(user, enrollBody(childId));

    expect(status).toBe(503);
    expect(mocks.storeVoiceSample).not.toHaveBeenCalled();
    expect(mocks.recordVoiceEnrollmentRequest).not.toHaveBeenCalled();
  });
});
