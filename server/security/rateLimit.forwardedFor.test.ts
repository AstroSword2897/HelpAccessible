/** @vitest-environment node */
/**
 * E2E-011 / AUDIT-018 (proven live): the limiter keyed on the first X-Forwarded-For entry, which the client writes.
 * Rotating it gave unlimited password guesses; pinning it to someone else's address locked them out. The key is now
 * the address Express resolves under `trust proxy` (one proxy in production), which a client cannot choose.
 */
import express from "express";
import type { Server } from "node:http";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { server as mswServer } from "../../test/setup";
import { rateLimit, resetRateLimitStateForTests } from "./rateLimit";

const MAX = 3;
let servers: Server[] = [];

async function appWith(trustProxy: number | false): Promise<string> {
  const app = express();
  if (trustProxy !== false) app.set("trust proxy", trustProxy);
  app.post("/login", rateLimit({ windowMs: 60_000, max: MAX, keyPrefix: `xff-${trustProxy}` }), (_req, res) => res.status(401).json({ message: "wrong" }));
  const server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  servers.push(server);
  return `http://127.0.0.1:${(server.address() as { port: number }).port}/login`;
}

async function attempts(url: string, forwardedFor: (i: number) => string | undefined, n: number): Promise<number[]> {
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const xff = forwardedFor(i);
    const res = await fetch(url, { method: "POST", headers: xff ? { "X-Forwarded-For": xff } : {} });
    out.push(res.status);
  }
  return out;
}

beforeAll(() => mswServer.close());
afterAll(() => mswServer.listen({ onUnhandledRequest: "error" }));
afterEach(async () => {
  resetRateLimitStateForTests();
  await Promise.all(servers.map((s) => new Promise((r) => s.close(r))));
  servers = [];
});

describe("auth rate limit cannot be steered by X-Forwarded-For (E2E-011)", () => {
  it("behind one proxy, rotating the client-written entries does not escape the limit", async () => {
    const url = await appWith(1);
    // The proxy appends the real client (203.0.113.7); the client controls everything before it.
    const statuses = await attempts(url, (i) => `198.51.100.${i}, 203.0.113.7`, MAX + 2);
    expect(statuses).toEqual([401, 401, 401, 429, 429]);
  });

  it("with no trusted proxy, the header is ignored and the socket address is limited", async () => {
    const url = await appWith(false);
    const statuses = await attempts(url, (i) => `198.51.100.${i}`, MAX + 1);
    expect(statuses).toEqual([401, 401, 401, 429]);
  });

  it("a client cannot spend another person's budget by naming their address", async () => {
    const url = await appWith(1);
    await attempts(url, () => `203.0.113.99, 192.0.2.1`, MAX + 1);
    // The real client 203.0.113.99 (as its proxy reports it) is untouched by the attacker naming it in front.
    const victim = await attempts(url, () => `203.0.113.99`, 1);
    expect(victim).toEqual([401]);
  });
});
