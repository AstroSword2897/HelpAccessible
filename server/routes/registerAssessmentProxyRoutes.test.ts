/** @vitest-environment node */
import express from "express";
import http from "node:http";
import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { server as mswServer } from "../../test/setup";
import { storage, resetStorageForTests, type MemoryStorage } from "../storage";
import { registerAssessmentProxyRoutes } from "./registerAssessmentProxyRoutes";

vi.mock("../assessmentServiceClient", () => ({
  isAssessmentViaService: () => true,
  getAssessmentServiceUrl: () => "http://127.0.0.1:9",
  getAssessmentServiceToken: () => "test-assessment-token-0123",
}));

type SessionUser = { id: number; email: string; name: string; role?: string };

async function withProxyApp(
  sessionUser: SessionUser | null,
  run: (request: (opts: { method: string; path: string; body?: unknown }) => Promise<{
    status: number;
    json: Record<string, unknown>;
  }>) => Promise<void>,
) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    if (sessionUser) {
      (req as express.Request & { sessionUser: SessionUser }).sessionUser = sessionUser;
    }
    next();
  });
  registerAssessmentProxyRoutes(app);
  const server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const { port } = server.address() as { port: number };
  const request = async ({ method, path, body }: { method: string; path: string; body?: unknown }) => {
    return new Promise<{ status: number; json: Record<string, unknown> }>((resolve, reject) => {
      const payload = body ? JSON.stringify(body) : undefined;
      const req = http.request(
        {
          hostname: "127.0.0.1",
          port,
          path,
          method,
          headers: payload
            ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) }
            : undefined,
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on("data", (c) => chunks.push(c));
          res.on("end", () => {
            const text = Buffer.concat(chunks).toString("utf8");
            let json: Record<string, unknown> = {};
            try {
              json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
            } catch {
              json = { raw: text };
            }
            resolve({ status: res.statusCode ?? 0, json });
          });
        },
      );
      req.on("error", reject);
      if (payload) req.write(payload);
      req.end();
    });
  };
  try {
    await run(request);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())));
  }
}

beforeAll(() => {
  mswServer.close();
});
afterAll(() => {
  mswServer.listen({ onUnhandledRequest: "error" });
});
beforeEach(() => {
  resetStorageForTests();
});

describe("registerAssessmentProxyRoutes S3 AuthZ", () => {
  it("returns 401 when unauthenticated on analyze", async () => {
    await withProxyApp(null, async (request) => {
      const res = await request({
        method: "POST",
        path: "/api/assessment/analyze",
        body: { childId: 1, scaleAnswers: { a: 1 }, freeResponses: {} },
      });
      expect(res.status).toBe(401);
    });
  });

  it("returns 403 when therapist lacks write on analyze", async () => {
    const mem = storage as MemoryStorage;
    const caregiver = await mem.createUser({
      email: `c-${Date.now()}@example.com`,
      passwordHash: "x",
      name: "C",
      role: "caregiver",
    } as Parameters<MemoryStorage["createUser"]>[0]);
    const therapist = await mem.createUser({
      email: `t-${Date.now()}@example.com`,
      passwordHash: "x",
      name: "T",
      role: "therapist",
    } as Parameters<MemoryStorage["createUser"]>[0]);
    const child = await mem.createChildProfile({
      userId: caregiver.id,
      name: "Kid",
      avatar: "a.png",
      theme: "calm",
      complexityLevel: 1,
      interfaceType: "hybrid",
    });
    await mem.createTherapistChildLink({
      therapistId: therapist.id,
      childId: child.id,
      caregiverId: caregiver.id,
      inviteId: 1,
    });

    await withProxyApp(
      { id: therapist.id, email: therapist.email, name: therapist.name, role: "therapist" },
      async (request) => {
        const res = await request({
          method: "POST",
          path: "/api/assessment/analyze",
          body: { childId: child.id, scaleAnswers: { communication: 1 }, freeResponses: {} },
        });
        expect(res.status).toBe(403);
      },
    );
  });
});
