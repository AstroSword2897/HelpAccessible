/** @vitest-environment node */
// AUD-11: the monolith proxy must present the service token assessment-service now requires.
import express from "express";
import http from "node:http";
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { api } from "@shared/routes";
import { server as mswServer } from "../../test/setup";
import { storage, resetStorageForTests, type MemoryStorage } from "../storage";
import { registerAssessmentProxyRoutes } from "./registerAssessmentProxyRoutes";

const upstream = vi.hoisted(() => ({ url: "", headers: [] as http.IncomingHttpHeaders[] }));
const TOKEN = "proxy-assessment-token-0123";

vi.mock("../assessmentServiceClient", () => ({
  isAssessmentViaService: () => true,
  getAssessmentServiceUrl: () => upstream.url,
  getAssessmentServiceToken: () => TOKEN,
}));

describe("assessment proxy forwards the service token", () => {
  let capture: Server;
  let app: Server;
  let appPort = 0;

  beforeAll(async () => {
    mswServer.close();
    resetStorageForTests();
    capture = await new Promise<Server>((resolve) => {
      const s = http.createServer((req, res) => {
        upstream.headers.push(req.headers);
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ ok: true }));
      }).listen(0, "127.0.0.1", () => resolve(s));
    });
    upstream.url = `http://127.0.0.1:${(capture.address() as { port: number }).port}`;

    const mem = storage as MemoryStorage;
    const caregiver = await mem.createUser({ email: `tok-${Date.now()}@example.com`, passwordHash: "x", name: "C", role: "caregiver" } as Parameters<MemoryStorage["createUser"]>[0]);
    const child = await mem.createChildProfile({ userId: caregiver.id, name: "Kid", avatar: "a.png", theme: "calm", complexityLevel: 1, interfaceType: "hybrid" });
    const ex = express();
    ex.use(express.json());
    ex.use((req, _res, next) => {
      (req as express.Request & { sessionUser: unknown }).sessionUser = { id: caregiver.id, email: caregiver.email, name: caregiver.name, role: "caregiver" };
      next();
    });
    registerAssessmentProxyRoutes(ex);
    app = await new Promise<Server>((resolve) => {
      const s = ex.listen(0, "127.0.0.1", () => resolve(s));
    });
    appPort = (app.address() as { port: number }).port;
    upstream.headers.length = 0;
    (globalThis as { __childId?: number }).__childId = child.id;
  });

  afterAll(async () => {
    await new Promise<void>((r) => app.close(() => r()));
    await new Promise<void>((r) => capture.close(() => r()));
    mswServer.listen({ onUnhandledRequest: "error" });
  });

  it("sends X-Auxel-Service-Token upstream after authorizing the child", async () => {
    const childId = (globalThis as { __childId?: number }).__childId;
    const status = await new Promise<number>((resolve, reject) => {
      http
        .get({ hostname: "127.0.0.1", port: appPort, path: `${api.skillAssessment.getLatest.path}?childId=${childId}` }, (res) => {
          res.resume();
          res.on("end", () => resolve(res.statusCode ?? 0));
        })
        .on("error", reject);
    });
    expect(status).toBe(200);
    expect(upstream.headers).toHaveLength(1);
    expect(upstream.headers[0]["x-auxel-service-token"]).toBe(TOKEN);
  });
});
