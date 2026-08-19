/** @vitest-environment node */
import express from "express";
import http from "node:http";
import type { Server } from "node:http";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { server as mswServer } from "../../test/setup";
import { registerLearnAndPlayRoutes } from "./registerLearnAndPlayRoutes";

type JsonResponse = { status: number; json: Record<string, unknown> };

async function withApp(
  env: { ENABLE_LEARN_AND_PLAY?: string; NODE_ENV?: string },
  run: (request: (path: string) => Promise<JsonResponse>) => Promise<void>,
) {
  const prevEnable = process.env.ENABLE_LEARN_AND_PLAY;
  const prevNode = process.env.NODE_ENV;
  if (env.ENABLE_LEARN_AND_PLAY === undefined) delete process.env.ENABLE_LEARN_AND_PLAY;
  else process.env.ENABLE_LEARN_AND_PLAY = env.ENABLE_LEARN_AND_PLAY;
  if (env.NODE_ENV) process.env.NODE_ENV = env.NODE_ENV;

  const app = express();
  app.use(express.json());
  registerLearnAndPlayRoutes(app);

  const server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const { port } = server.address() as { port: number };

  const request = (path: string): Promise<JsonResponse> =>
    new Promise((resolve, reject) => {
      http.get(`http://127.0.0.1:${port}${path}`, (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          resolve({
            status: res.statusCode ?? 0,
            json: text ? (JSON.parse(text) as Record<string, unknown>) : {},
          });
        });
      }).on("error", reject);
    });

  try {
    await run(request);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
    process.env.NODE_ENV = prevNode;
    if (prevEnable === undefined) delete process.env.ENABLE_LEARN_AND_PLAY;
    else process.env.ENABLE_LEARN_AND_PLAY = prevEnable;
  }
}

beforeAll(() => {
  mswServer.close();
});

afterAll(() => {
  mswServer.listen({ onUnhandledRequest: "error" });
});

describe("Learn & Play feature flag", () => {
  afterEach(() => {
    delete process.env.ENABLE_LEARN_AND_PLAY;
  });

  it("returns FEATURE_DISABLED 404 in production when unset", async () => {
    await withApp({ NODE_ENV: "production" }, async (request) => {
      const res = await request("/api/learn-and-play/config");
      expect(res.status).toBe(404);
      expect(res.json).toEqual({
        error: { code: "FEATURE_DISABLED", message: "Learn & Play is not enabled" },
      });
    });
  });

  it("still requires auth when enabled (test default)", async () => {
    await withApp({ NODE_ENV: "test", ENABLE_LEARN_AND_PLAY: "1" }, async (request) => {
      const res = await request("/api/learn-and-play/config");
      expect(res.status).toBe(401);
    });
  });
});
