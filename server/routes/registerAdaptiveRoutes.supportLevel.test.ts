/** @vitest-environment node */
/**
 * 2026-10-28 (docs/ADAPTIVE_UI_NOTES.md): a locked tablet can't read GET /api/skill-assessment (child-mode gate), so
 * the adaptive baseline fell back to level 2 for every child. The adaptive state, which a locked tablet may read,
 * now carries the assessed support level.
 */
import express from "express";
import http from "node:http";
import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { server as mswServer } from "../../test/setup";
import { storage, resetStorageForTests } from "../storage";
import { registerAdaptiveRoutes } from "./registerAdaptiveRoutes";
import { childModeGate } from "../security/childModeGate";

beforeAll(() => mswServer.close());
afterAll(() => mswServer.listen({ onUnhandledRequest: "error" }));
beforeEach(() => resetStorageForTests());

type SessionUser = { id: number; email: string; name: string; role: "caregiver" };

async function getJson(user: SessionUser, childMode: { active: boolean; childId: number | null }, path: string) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    Object.assign(req, { sessionUser: user, childMode });
    next();
  });
  app.use(childModeGate);
  registerAdaptiveRoutes(app);
  app.get("/api/skill-assessment", (_req, res) => res.json({ reached: true }));
  const server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const { port } = server.address() as { port: number };
  try {
    return await new Promise<{ status: number; json: Record<string, unknown> }>((resolve, reject) => {
      http
        .get({ hostname: "127.0.0.1", port, path }, (res) => {
          let text = "";
          res.on("data", (c) => (text += c));
          res.on("end", () => resolve({ status: res.statusCode ?? 0, json: text ? JSON.parse(text) : {} }));
        })
        .on("error", reject);
    });
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
  }
}

async function caregiverWithChild(supportLevel: number | null) {
  const user = await storage.createUser({ email: `al-${Math.random()}@example.test`, passwordHash: "h", name: "P", role: "caregiver" });
  const child = await storage.createChildProfile({ userId: user.id, name: "Kid", avatar: "a.png", complexityLevel: 1, interfaceType: "hybrid" } as never);
  if (supportLevel != null) {
    await storage.createSkillAssessment({
      childId: child.id,
      supportLevel,
      recommendedComplexity: 1,
      domainScores: { communication: 1, social: 1, adaptive: 1, play: 1 },
    } as never);
  }
  return { user: { id: user.id, email: user.email, name: "P", role: "caregiver" as const }, childId: child.id };
}

describe("the locked tablet gets the assessed support level (adaptive baseline)", () => {
  it("a locked tablet is refused the assessment itself, but its adaptive state carries the level", async () => {
    const { user, childId } = await caregiverWithChild(3);
    const locked = { active: true, childId };
    expect((await getJson(user, locked, `/api/skill-assessment?childId=${childId}`)).status).toBe(403);
    const state = await getJson(user, locked, `/api/adaptive/state?childId=${childId}`);
    expect(state.status).toBe(200);
    expect(state.json.assessmentSupportLevel).toBe(3);
  });

  it("with no assessment the level is null, never a made-up default", async () => {
    const { user, childId } = await caregiverWithChild(null);
    const state = await getJson(user, { active: false, childId: null }, `/api/adaptive/state?childId=${childId}`);
    expect(state.status).toBe(200);
    expect(state.json.assessmentSupportLevel).toBeNull();
  });
});
