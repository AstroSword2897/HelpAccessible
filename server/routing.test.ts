/** @vitest-environment node */
import express from "express";
import http from "node:http";
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { server as mswServer } from "../test/setup";
import { registerRoutes } from "./routes";

type HttpResult = { status: number; headers: http.IncomingHttpHeaders; body: string };

async function withApp(run: (request: (path: string) => Promise<HttpResult>) => Promise<void>) {
  const app = express();
  app.use(express.json());
  const httpServer = http.createServer(app);
  await registerRoutes(httpServer, app);

  await new Promise<void>((resolve) => httpServer.listen(0, "127.0.0.1", () => resolve()));
  const { port } = httpServer.address() as { port: number };

  const request = (path: string): Promise<HttpResult> =>
    new Promise((resolve, reject) => {
      http.get(`http://127.0.0.1:${port}${path}`, (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () =>
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString("utf8"),
          }),
        );
      }).on("error", reject);
    });

  try {
    await run(request);
  } finally {
    await new Promise<void>((resolve, reject) => {
      httpServer.close((err) => (err ? reject(err) : resolve()));
    });
  }
}

beforeAll(() => {
  mswServer.close();
});

afterAll(() => {
  mswServer.listen({ onUnhandledRequest: "error" });
});

describe("API routing vs SPA fallback", () => {
  it("GET /health returns JSON liveness, not HTML", async () => {
    await withApp(async (request) => {
      const res = await request("/health");
      expect(res.status).toBe(200);
      expect(res.headers["content-type"]).toMatch(/application\/json/);
      expect(res.body).not.toMatch(/<!DOCTYPE/i);
      const body = JSON.parse(res.body) as { status: string; checks?: unknown };
      expect(body).toEqual({ status: "ok", release: "dev" });
      expect(body).not.toHaveProperty("checks");
    });
  });

  it("GET /ready returns JSON, not HTML", async () => {
    await withApp(async (request) => {
      const res = await request("/ready");
      expect([200, 503]).toContain(res.status);
      expect(res.headers["content-type"]).toMatch(/application\/json/);
      expect(res.body).not.toMatch(/<!DOCTYPE/i);
      const body = JSON.parse(res.body) as { status: string; checks: unknown };
      expect(body.checks).toEqual(
        expect.objectContaining({ postgres: expect.any(String), redis: expect.any(String) }),
      );
    });
  });

  it("GET /api returns JSON 404, not HTML", async () => {
    await withApp(async (request) => {
      const res = await request("/api");
      expect(res.status).toBe(404);
      expect(res.headers["content-type"]).toMatch(/application\/json/);
      expect(res.body).not.toMatch(/<!DOCTYPE/i);
    });
  });

  it("GET unknown /api path returns JSON 404, not HTML", async () => {
    await withApp(async (request) => {
      const res = await request("/api/no-such-route");
      expect(res.status).toBe(404);
      expect(res.headers["content-type"]).toMatch(/application\/json/);
      expect(res.body).not.toMatch(/<!DOCTYPE/i);
    });
  });
});
