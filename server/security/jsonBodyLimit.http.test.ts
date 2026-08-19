/** @vitest-environment node */
import express from "express";
import http from "node:http";
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { server as mswServer } from "../../test/setup";
import { jsonBodyLimitForPath } from "./jsonBodyLimit";

async function postJson(
  port: number,
  path: string,
  body: string,
): Promise<{ status: number }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: "127.0.0.1",
        port,
        path,
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(body),
        },
      },
      (res) => {
        res.resume();
        res.on("end", () => resolve({ status: res.statusCode ?? 0 }));
      },
    );
    req.on("error", reject);
    req.write(body);
    req.end();
  });
}

describe("path-aware JSON body limits", () => {
  beforeAll(() => {
    mswServer.close();
  });
  afterAll(() => {
    mswServer.listen({ onUnhandledRequest: "error" });
  });

  it("rejects oversized JSON on ordinary API paths with 413", async () => {
    const app = express();
    app.use((req, res, next) => {
      express.json({ limit: jsonBodyLimitForPath(req.path) })(req, res, next);
    });
    app.post("/api/session-logs", (_req, res) => {
      res.json({ ok: true });
    });
    app.use((err: { status?: number; statusCode?: number }, _req: express.Request, res: express.Response, next: express.NextFunction) => {
      const status = err.status || err.statusCode || 500;
      if (res.headersSent) return next(err);
      res.status(status).json({ message: "payload too large" });
    });

    const server = await new Promise<Server>((resolve) => {
      const s = app.listen(0, "127.0.0.1", () => resolve(s));
    });
    const { port } = server.address() as { port: number };
    try {
      const oversized = JSON.stringify({ blob: "x".repeat(200_000) });
      const res = await postJson(port, "/api/session-logs", oversized);
      expect(res.status).toBe(413);
    } finally {
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    }
  });
});
