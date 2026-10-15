/** @vitest-environment node */
/**
 * VERIFY-7: an upstream service body that isn't JSON must never reach the browser as text/html on
 * AuXel's origin, through either same-origin service proxy.
 */
import express from "express";
import http from "node:http";
import type { Server } from "node:http";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { server as mswServer } from "../../test/setup";

vi.mock("../aacServiceClient", () => ({
  isAacViaService: () => true,
  getAacServiceUrl: () => "http://aac.test",
  getAacServiceToken: () => "test-aac-token-0123456789",
}));
vi.mock("../assessmentServiceClient", () => ({
  isAssessmentViaService: () => true,
  getAssessmentServiceUrl: () => "http://assessment.test",
  getAssessmentServiceToken: () => "test-assessment-token-0123",
}));

import { resetStorageForTests, storage } from "../storage";
import { registerAacProxyRoutes } from "./registerAacProxyRoutes";
import { registerAssessmentProxyRoutes } from "./registerAssessmentProxyRoutes";

const HTML = "<html><body><script>alert(document.cookie)</script></body></html>";

type Reply = { status: number; contentType: string; body: string };

async function caregiverWithChild() {
  const stamp = `${Date.now()}-${Math.random()}`;
  const user = await storage.createUser({ email: `${stamp}@example.com`, passwordHash: "h", name: "C", role: "caregiver" });
  const child = await storage.createChildProfile({
    userId: user.id,
    name: "Kid",
    avatar: "a.png",
    theme: "calm",
    complexityLevel: 1,
    interfaceType: "hybrid",
  });
  return { user, childId: child.id };
}

async function get(sessionUser: { id: number; email: string; name: string }, path: string): Promise<Reply> {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as express.Request & { sessionUser: typeof sessionUser }).sessionUser = sessionUser;
    next();
  });
  registerAacProxyRoutes(app, { ingestLimiter: (_req, _res, next) => next() });
  registerAssessmentProxyRoutes(app);
  const server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const { port } = server.address() as { port: number };
  try {
    return await new Promise<Reply>((resolve, reject) => {
      http
        .get({ hostname: "127.0.0.1", port, path }, (res) => {
          let body = "";
          res.on("data", (c) => (body += c));
          res.on("end", () =>
            resolve({ status: res.statusCode ?? 0, contentType: String(res.headers["content-type"] ?? ""), body }),
          );
        })
        .on("error", reject);
    });
  } finally {
    await new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())));
  }
}

function upstreamAnswers(response: () => Response) {
  vi.stubGlobal("fetch", vi.fn(async () => response()));
}

beforeAll(() => mswServer.close());
afterAll(() => mswServer.listen({ onUnhandledRequest: "error" }));
beforeEach(() => resetStorageForTests());
afterEach(() => vi.unstubAllGlobals());

describe.each([
  ["/api/aac/boards", "aac-service"],
  ["/api/skill-assessment", "assessment-service"],
])("%s relays a non-JSON %s body as text/plain (VERIFY-7)", (route) => {
  it("an upstream HTML error page reaches the browser as text/plain, status and bytes kept", async () => {
    const { user, childId } = await caregiverWithChild();
    upstreamAnswers(() => new Response(HTML, { status: 502, headers: { "content-type": "text/html" } }));

    const reply = await get(user, `${route}?childId=${childId}`);

    expect(reply.status).toBe(502);
    expect(reply.contentType).toBe("text/plain; charset=utf-8");
    expect(reply.body).toBe(HTML);
  });

  it("JSON is still relayed as JSON", async () => {
    const { user, childId } = await caregiverWithChild();
    upstreamAnswers(() => Response.json({ ok: true }, { status: 200 }));

    const reply = await get(user, `${route}?childId=${childId}`);

    expect(reply.status).toBe(200);
    expect(reply.contentType).toMatch(/^application\/json/);
    expect(JSON.parse(reply.body)).toEqual({ ok: true });
  });
});
