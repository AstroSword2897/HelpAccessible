/** @vitest-environment node */
/**
 * B-1: the final error handler logs through the structured logger. An intended 4xx is an `info` line with its real
 * status and no stack; an unexpected error is an `error` line with its stack. Nothing goes to console.error.
 */
import express, { type Express } from "express";
import http from "node:http";
import type { Server } from "node:http";
import { Writable } from "node:stream";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { server as mswServer } from "../../test/setup";
import { createLogger } from "../log";
import { createApiErrorHandler, httpErrorStatus } from "./apiErrorHandler";

type LogLine = Record<string, unknown>;

function capturingLogger() {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk, _encoding, done) {
      lines.push(String(chunk));
      done();
    },
  });
  return { logger: createLogger(stream), lines, parsed: () => lines.map((l) => JSON.parse(l) as LogLine) };
}

async function serve(app: Express, run: (port: number) => Promise<void>) {
  const server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  try {
    await run((server.address() as { port: number }).port);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

function send(port: number, method: string, path: string, body?: string, headers: Record<string, string> = {}) {
  return new Promise<{ status: number; text: string }>((resolve, reject) => {
    const req = http.request({ hostname: "127.0.0.1", port, path, method, headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, text: Buffer.concat(chunks).toString("utf8") }));
    });
    req.on("error", reject);
    if (body) req.write(body);
    req.end();
  });
}

beforeAll(() => mswServer.close());
afterAll(() => mswServer.listen({ onUnhandledRequest: "error" }));
afterEach(() => vi.restoreAllMocks());

describe("httpErrorStatus (B-1)", () => {
  it("uses an integer status or statusCode from 400 to 599", () => {
    expect(httpErrorStatus({ status: 404 })).toBe(404);
    expect(httpErrorStatus({ statusCode: 413 })).toBe(413);
    expect(httpErrorStatus({ status: 503 })).toBe(503);
  });

  it("treats a missing, non-error or non-integer status as 500", () => {
    expect(httpErrorStatus(new Error("x"))).toBe(500);
    expect(httpErrorStatus({ status: 200 })).toBe(500);
    expect(httpErrorStatus({ status: 302 })).toBe(500);
    expect(httpErrorStatus({ status: 600 })).toBe(500);
    expect(httpErrorStatus({ status: "404" })).toBe(500);
    expect(httpErrorStatus(undefined)).toBe(500);
    expect(httpErrorStatus(null)).toBe(500);
  });
});

describe("createApiErrorHandler (B-1)", () => {
  it("an intended 404 keeps its body and is logged at info with its real status and no stack", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { logger, lines, parsed } = capturingLogger();
    const app = express();
    app.get("/api/child-profile", () => {
      throw Object.assign(new Error("No child profile found"), { status: 404 });
    });
    app.use(createApiErrorHandler(logger));

    await serve(app, async (port) => {
      const res = await send(port, "GET", "/api/child-profile?childId=7");
      expect(res.status).toBe(404);
      expect(JSON.parse(res.text)).toEqual({ message: "No child profile found" });
    });

    expect(lines).toHaveLength(1);
    const [line] = parsed();
    expect(line).toMatchObject({
      level: "info",
      event_type: "http_handled_error",
      method: "GET",
      path: "/api/child-profile",
      status_code: 404,
      error_type: "Error",
    });
    expect(lines[0]).not.toContain("Internal Server Error");
    expect(lines[0]).not.toContain("stack");
    expect(lines[0]).not.toContain("childId=7");
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("an unexpected error answers 500 without its message and is logged at error with its stack", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { logger, parsed } = capturingLogger();
    const app = express();
    app.get("/api/boom", async () => {
      throw new Error("connect ECONNREFUSED 10.0.0.5:5432");
    });
    app.use(createApiErrorHandler(logger));

    await serve(app, async (port) => {
      const res = await send(port, "GET", "/api/boom");
      expect(res.status).toBe(500);
      expect(JSON.parse(res.text)).toEqual({ message: "Internal Server Error" });
      expect(res.text).not.toContain("ECONNREFUSED");
    });

    const [line] = parsed();
    expect(line).toMatchObject({
      level: "error",
      event_type: "http_unhandled_error",
      method: "GET",
      path: "/api/boom",
      status_code: 500,
    });
    expect(line.err).toMatchObject({
      type: "Error",
      message: "connect ECONNREFUSED 10.0.0.5:5432",
      stack: expect.stringContaining("connect ECONNREFUSED"),
    });
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("an error with an out-of-range status is treated as a 500 failure, not passed through", async () => {
    const { logger, parsed } = capturingLogger();
    const app = express();
    app.get("/api/odd", () => {
      throw Object.assign(new Error("odd internal detail"), { status: 200 });
    });
    app.use(createApiErrorHandler(logger));

    await serve(app, async (port) => {
      const res = await send(port, "GET", "/api/odd");
      expect(res.status).toBe(500);
      expect(JSON.parse(res.text)).toEqual({ message: "Internal Server Error" });
    });
    expect(parsed()[0]).toMatchObject({ level: "error", status_code: 500 });
  });

  it("a malformed JSON body answers 400 and the raw body (a password here) never reaches the log", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { logger, lines, parsed } = capturingLogger();
    const app = express();
    app.use(express.json());
    app.post("/api/auth/login", (_req, res) => {
      res.json({ ok: true });
    });
    app.use(createApiErrorHandler(logger));

    const body = '{"email":"a@example.test","password":"fixture-secret-123"';
    await serve(app, async (port) => {
      const res = await send(port, "POST", "/api/auth/login", body, {
        "Content-Type": "application/json",
        "Content-Length": String(Buffer.byteLength(body)),
      });
      expect(res.status).toBe(400);
    });

    expect(lines).toHaveLength(1);
    expect(lines[0]).not.toContain("fixture-secret-123");
    expect(parsed()[0]).toMatchObject({
      level: "info",
      event_type: "http_handled_error",
      status_code: 400,
      error_code: "entity.parse.failed",
    });
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("when the response has already started, it still logs and hands the error to Express", async () => {
    const { logger, parsed } = capturingLogger();
    const app = express();
    app.get("/api/stream", (_req, res, next) => {
      res.status(200).write("partial");
      next(new Error("stream broke"));
    });
    app.use(createApiErrorHandler(logger));
    const delegated: unknown[] = [];
    app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
      delegated.push(err);
      res.end();
    });

    await serve(app, async (port) => {
      const res = await send(port, "GET", "/api/stream");
      expect(res.status).toBe(200);
    });
    expect(parsed()[0]).toMatchObject({ level: "error", status_code: 500 });
    expect(delegated).toHaveLength(1);
    expect((delegated[0] as Error).message).toBe("stream broke");
  });
});
