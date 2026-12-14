/** @vitest-environment node */
// Sweep B-8 (ARCHITECTURE.md, Server Bootstrap): the voice paths accept JSON bodies of about 104 MB. Their session is
// resolved before the body is read; without one the request is refused with 401 and the body is never parsed.
import express from "express";
import http from "node:http";
import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { server as mswServer } from "../../test/setup";
import { resetStorageForTests, storage } from "../storage";
import { getRuntimeSessionStore } from "../sessionStore";
import { installBodyParsers } from "./bodyParsers";

const VOICE_PATH = "/api/communication/voice-enroll";
const ORDINARY_PATH = "/api/session-logs";

/** status 0: the server closed the connection before the upload finished (a refused large body may end this way). */
type Reply = { status: number; body: Record<string, unknown> };

let server: Server;
let port = 0;
let voiceRouteHits = 0;

function post(path: string, body: string, cookie?: string): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const headers: Record<string, string | number> = { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) };
    if (cookie) headers.Cookie = cookie;
    const req = http.request({ hostname: "127.0.0.1", port, path, method: "POST", headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => {
        const text = Buffer.concat(chunks).toString("utf8");
        let parsed: Record<string, unknown> = {};
        try {
          parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
        } catch {
          parsed = { raw: text.slice(0, 80) };
        }
        resolve({ status: res.statusCode ?? 0, body: parsed });
      });
    });
    // A refused upload may close the socket before the whole body is written; that is the point.
    req.on("error", (err: NodeJS.ErrnoException) =>
      err.code === "EPIPE" || err.code === "ECONNRESET" ? resolve({ status: 0, body: {} }) : reject(err),
    );
    req.end(body);
  });
}

async function signedInCookie(): Promise<string> {
  const user = await storage.createUser({ email: `voice-${Math.random().toString(36).slice(2)}@example.test`, passwordHash: "x", name: "P", role: "caregiver" });
  const store = getRuntimeSessionStore();
  const session = await store.createSession({ id: user.id, email: user.email, name: user.name });
  return `${store.cookieName}=${session.token}`;
}

beforeAll(async () => {
  mswServer.close();
  const app = express();
  installBodyParsers(app);
  const echo = (req: express.Request, res: express.Response) => res.json({ parsedBytes: JSON.stringify(req.body ?? null).length });
  app.post(VOICE_PATH, (req, res) => {
    voiceRouteHits += 1;
    echo(req, res);
  });
  app.post(ORDINARY_PATH, echo);
  app.use((err: { status?: number }, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    res.status(err.status ?? 500).json({ message: "body error" });
  });
  server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  port = (server.address() as { port: number }).port;
});
afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  mswServer.listen({ onUnhandledRequest: "error" });
});
beforeEach(() => {
  resetStorageForTests();
  voiceRouteHits = 0;
});

describe("voice paths: session before body (B-8)", () => {
  it("refuses an anonymous request with 401 without parsing its body", async () => {
    // Malformed JSON: had the parser run, the answer would be 400. 401 proves it never did.
    const res = await post(VOICE_PATH, "{not json");
    expect(res.status).toBe(401);
    expect(voiceRouteHits).toBe(0);
  });

  it("refuses an anonymous multi-megabyte body: 401 or the connection closed, never parsed", async () => {
    const res = await post(VOICE_PATH, JSON.stringify({ clips: ["a".repeat(3 * 1024 * 1024)] }));
    expect([401, 0]).toContain(res.status);
    expect(voiceRouteHits).toBe(0);
  });

  it("refuses a forged session cookie with 401", async () => {
    const res = await post(VOICE_PATH, "{not json", `${getRuntimeSessionStore().cookieName}=forged-token`);
    expect(res.status).toBe(401);
    expect(voiceRouteHits).toBe(0);
  });

  it("parses a signed-in caregiver's large voice body under the voice limit", async () => {
    const cookie = await signedInCookie();
    const body = JSON.stringify({ clips: ["a".repeat(1024 * 1024)] });
    const res = await post(VOICE_PATH, body, cookie);
    expect(res.status).toBe(200);
    expect(res.body.parsedBytes).toBe(body.length);
    expect(voiceRouteHits).toBe(1);
  });
});

describe("ordinary paths are unchanged", () => {
  it("still parses without a session (the route decides auth): malformed JSON is a 400 from the parser", async () => {
    expect((await post(ORDINARY_PATH, "{not json")).status).toBe(400);
  });

  it("still applies the 100kb default limit", async () => {
    expect((await post(ORDINARY_PATH, JSON.stringify({ x: "a".repeat(200 * 1024) }))).status).toBe(413);
  });
});
