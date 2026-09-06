/** @vitest-environment node */
import express from "express";
import http from "node:http";
import type { Server } from "node:http";
import { registerLearnAndPlayRoutes } from "./registerLearnAndPlayRoutes";

export type JsonResponse = { status: number; json: Record<string, unknown> };

export async function withApp(
  sessionUser: { id: number; email: string; name: string; role?: "caregiver" | "therapist" } | null,
  run: (request: (method: string, path: string, body?: unknown) => Promise<JsonResponse>) => Promise<void>,
) {
  const prevEnable = process.env.ENABLE_LEARN_AND_PLAY;
  const prevNode = process.env.NODE_ENV;
  process.env.ENABLE_LEARN_AND_PLAY = "1";
  process.env.NODE_ENV = "test";

  const app = express();
  app.use(express.json());
  if (sessionUser) {
    app.use((req, _res, next) => {
      (req as express.Request & { sessionUser: typeof sessionUser }).sessionUser = sessionUser;
      next();
    });
  }
  registerLearnAndPlayRoutes(app);

  const server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const { port } = server.address() as { port: number };

  const request = (method: string, path: string, body?: unknown): Promise<JsonResponse> =>
    new Promise((resolve, reject) => {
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
            if (text) {
              try {
                json = JSON.parse(text) as Record<string, unknown>;
              } catch {
                json = { raw: text.slice(0, 80) };
              }
            }
            resolve({
              status: res.statusCode ?? 0,
              json,
            });
          });
        },
      );
      req.on("error", reject);
      if (payload) req.write(payload);
      req.end();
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
