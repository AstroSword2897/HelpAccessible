/**
 * VERIFY-3: an unreadable cookie is a 401 JSON answer, and nothing that escapes a route can turn
 * into an HTML error page with a stack trace. See docs/backlog/VERIFY-3-auth-malformed-cookie.md.
 */
import http from "node:http";
import { randomBytes } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { createApp, jsonErrorHandler } from "../src/app";
import { COOKIE_NAME } from "../src/http";

type Reply = { status: number; type: string | undefined; body: string };

async function verify(cookie: string, lookup: (token: string) => Promise<null>): Promise<Reply> {
  // Bind 127.0.0.1 and wait: listen(0) binds every interface and another server can hold 127.0.0.1 on that port.
  const server = await new Promise<http.Server>((resolve) => {
    const s = createApp({ lookup }).listen(0, "127.0.0.1", () => resolve(s));
  });
  const port = (server.address() as { port: number }).port;
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, path: "/v1/session/verify", method: "POST", headers: { cookie } }, (res) => {
      let body = "";
      res.on("data", (c) => (body += c));
      res.on("end", () => {
        server.close();
        resolve({ status: res.statusCode ?? 0, type: res.headers["content-type"], body });
      });
    });
    req.on("error", (err) => {
      server.close();
      reject(err);
    });
    req.end();
  });
}

describe("auth-service: malformed cookies and escaped errors (VERIFY-3)", () => {
  it("a malformed unrelated cookie doesn't hide the session cookie", async () => {
    const token = randomBytes(16).toString("hex");
    const lookup = vi.fn(async () => null);
    const reply = await verify(`other=%E0%A4%A; ${COOKIE_NAME}=${token}`, lookup);
    expect(lookup).toHaveBeenCalledWith(token);
    expect(reply.status).toBe(401);
    expect(reply.type).toMatch(/^application\/json/);
    expect(JSON.parse(reply.body)).toMatchObject({ code: "unauthorized" });
  });

  it("only a malformed cookie is 401 JSON, not a 500", async () => {
    const lookup = vi.fn(async () => null);
    const reply = await verify("other=%E0%A4%A", lookup);
    expect(lookup).not.toHaveBeenCalled();
    expect(reply.status).toBe(401);
    expect(reply.type).toMatch(/^application\/json/);
    expect(reply.body).not.toMatch(/URIError|<html|at decodeURIComponent/i);
  });

  it("a malformed session cookie itself is 401 JSON, not a 500 (the live reproduction)", async () => {
    const lookup = vi.fn(async () => null);
    const reply = await verify(`${COOKIE_NAME}=%E0%A4%A`, lookup);
    expect(lookup).not.toHaveBeenCalled();
    expect(reply.status).toBe(401);
    expect(reply.type).toMatch(/^application\/json/);
    expect(reply.body).not.toMatch(/URIError|<html|at decodeURIComponent/i);
  });

  it("createApp mounts jsonErrorHandler as its last layer", () => {
    const app = createApp({ lookup: async () => null }) as unknown as { router: { stack: Array<{ handle: unknown }> } };
    expect(app.router.stack.at(-1)?.handle).toBe(jsonErrorHandler);
  });

  it("jsonErrorHandler answers 500 JSON with the request id and no stack", () => {
    const json = vi.fn();
    const status = vi.fn(() => ({ json }));
    const req = { auxelRequestId: "req_0123456789" };
    const res = { headersSent: false, status };
    jsonErrorHandler(new Error("secret internal detail"), req as never, res as never, vi.fn());
    expect(status).toHaveBeenCalledWith(500);
    expect(json).toHaveBeenCalledWith({ code: "internal_error", message: "Internal Server Error", requestId: "req_0123456789" });
    expect(JSON.stringify(json.mock.calls)).not.toContain("secret internal detail");
  });
});
