/** @vitest-environment node */
import express from "express";
import http from "node:http";
import type { Server } from "node:http";
import { sessionMiddleware } from "./httpContext";
import { childModeGate } from "../security/childModeGate";
import { getRuntimeSessionStore } from "../sessionStore";

/** `setCookie`: the response's Set-Cookie headers, for tests of session rotation. */
export type JsonResponse = { status: number; json: Record<string, unknown>; setCookie?: string[] };

/**
 * A real (not faked) session — mounts the actual sessionMiddleware + childModeGate, so tests
 * exercise the genuine cookie -> req.sessionUser/req.childMode resolution path rather than a
 * per-file fake middleware that injects sessionUser directly. Needed here because
 * registerChildModeRoutes reads the raw session token from the cookie itself.
 */
export async function withRealSessionApp(
  register: (app: express.Express) => void,
  run: (opts: {
    request: (method: string, path: string, body?: unknown, cookie?: string, extraHeaders?: Record<string, string>) => Promise<JsonResponse>;
    loginAs: (user: { id: number; email: string; name: string }) => Promise<string>;
  }) => Promise<void>,
) {
  const app = express();
  app.use(express.json());
  app.use(sessionMiddleware);
  app.use("/api", childModeGate);
  register(app);

  const server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const { port } = server.address() as { port: number };

  const request = (
    method: string,
    path: string,
    body?: unknown,
    cookie?: string,
    extraHeaders?: Record<string, string>,
  ): Promise<JsonResponse> =>
    new Promise((resolve, reject) => {
      const payload = body !== undefined ? JSON.stringify(body) : undefined;
      const headers: Record<string, string> = { ...extraHeaders };
      if (payload) {
        headers["Content-Type"] = "application/json";
        headers["Content-Length"] = String(Buffer.byteLength(payload));
      }
      if (cookie) headers["Cookie"] = cookie;
      const req = http.request({ hostname: "127.0.0.1", port, path, method, headers }, (res) => {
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
          resolve({ status: res.statusCode ?? 0, json, setCookie: res.headers["set-cookie"] ?? [] });
        });
      });
      req.on("error", reject);
      if (payload) req.write(payload);
      req.end();
    });

  const loginAs = async (user: { id: number; email: string; name: string }): Promise<string> => {
    const store = getRuntimeSessionStore();
    const session = await store.createSession({ id: user.id, email: user.email, name: user.name });
    return `${store.cookieName}=${session.token}`;
  };

  try {
    await run({ request, loginAs });
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
}
