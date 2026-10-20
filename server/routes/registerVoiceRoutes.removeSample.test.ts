/** @vitest-environment node */
/**
 * S3-4 §2.3: removing a child's voice sample also removes the embeddings voice-service built from it
 * (the enrollment latents and the sample's reference latents). If voice-service is down, the removal
 * still succeeds and the items stay on record for the sweeper.
 */
import { createHash } from "node:crypto";
import express from "express";
import http from "node:http";
import type { Server } from "node:http";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { server as mswServer } from "../../test/setup";
import { resetStorageForTests, storage } from "../storage";
import { storeVoiceSample } from "../voiceSamples";
import { registerVoiceRoutes } from "./registerVoiceRoutes";

type SessionUser = { id: number; email: string; name: string };
const VOICE = "http://voice.internal.test";
const ENROLLMENT = "e".repeat(64);
const SAMPLE = Buffer.from("RIFF....WAVEfmt sample bytes for the test, long enough to count");

async function removeSample(sessionUser: SessionUser, childId: number): Promise<number> {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as express.Request & { sessionUser: SessionUser }).sessionUser = sessionUser;
    (req as express.Request & { childMode: unknown }).childMode = { active: false, childId: null };
    next();
  });
  registerVoiceRoutes(app);
  const srv = await new Promise<Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const { port } = srv.address() as { port: number };
  try {
    return await new Promise<number>((resolve, reject) => {
      const req = http.request(
        { host: "127.0.0.1", port, path: `/api/communication/voice-sample?childId=${childId}`, method: "DELETE" },
        (res) => {
          res.resume();
          res.on("end", () => resolve(res.statusCode ?? 0));
        },
      );
      req.on("error", reject);
      req.end();
    });
  } finally {
    await new Promise<void>((resolve) => srv.close(() => resolve()));
  }
}

async function caregiverWithVoice() {
  const user = await storage.createUser({ email: `voice-${Math.random()}@example.com`, passwordHash: "h", name: "C", role: "caregiver" });
  const child = await storage.createChildProfile({ userId: user.id, name: "Kid", avatar: "a.png", theme: "calm", complexityLevel: 1, interfaceType: "hybrid" });
  await storeVoiceSample(child.id, SAMPLE, "audio/wav");
  await storage.setVoiceEnrollmentId(child.id, ENROLLMENT);
  return { user: { id: user.id, email: user.email, name: user.name }, childId: child.id };
}

const sampleHash = createHash("sha256").update(SAMPLE).digest("hex");

beforeAll(() => mswServer.close());
afterAll(() => mswServer.listen({ onUnhandledRequest: "error" }));
beforeEach(() => {
  resetStorageForTests();
  vi.stubEnv("VOICE_TTS_SERVICE_URL", VOICE);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("DELETE /api/communication/voice-sample removes the voice embeddings (S3-4)", () => {
  it("asks voice-service to delete the enrollment and the sample's reference latents", async () => {
    const { user, childId } = await caregiverWithVoice();
    const sent: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        sent.push({ url, body: JSON.parse(String(init.body)) });
        return new Response(JSON.stringify({ deleted: 2, missing: 0 }), { status: 200 });
      }),
    );

    expect(await removeSample(user, childId)).toBe(200);

    expect(sent).toEqual([
      { url: `${VOICE}/embeddings/delete`, body: { enrollment_ids: [ENROLLMENT], reference_hashes: [sampleHash] } },
    ]);
    expect(await storage.getVoiceEnrollmentId(childId)).toBeNull();
    expect(await storage.listPendingVoiceDeletions(10)).toEqual([]);
  });

  it("when voice-service is down the removal still succeeds and both items stay on record", async () => {
    const { user, childId } = await caregiverWithVoice();
    vi.stubGlobal("fetch", vi.fn(async () => new Response("unavailable", { status: 503 })));

    expect(await removeSample(user, childId)).toBe(200);

    const pending = await storage.listPendingVoiceDeletions(10);
    expect(pending.map(({ kind, itemId, attempts }) => ({ kind, itemId, attempts }))).toEqual([
      { kind: "enrollment", itemId: ENROLLMENT, attempts: 1 },
      { kind: "reference", itemId: sampleHash, attempts: 1 },
    ]);
  });
});
