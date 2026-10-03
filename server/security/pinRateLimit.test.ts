/** @vitest-environment node */
/**
 * Parental PIN rate limiting: only failed checks may count. Before this, successes counted and
 * each tablet exit made two checks (pin/verify + child-mode/exit), so a caregiver entering the
 * correct PIN got 429 "Too many PIN attempts" after ordinary use (reproduced in the browser).
 */
import express from "express";
import type { Server } from "node:http";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { server as mswServer } from "../../test/setup";
import { rateLimit, resetRateLimitStateForTests } from "./rateLimit";

async function withApp(opts: { refund: boolean }, run: (check: (correct: boolean) => Promise<number>) => Promise<void>) {
  const app = express();
  app.use(express.json());
  app.post(
    "/pin",
    rateLimit({ windowMs: 60_000, max: 5, keyFn: () => "parental-pin:u:1", refundSuccessfulRequests: opts.refund }),
    (req, res) => (req.body.correct ? res.json({ ok: true }) : res.status(401).json({ ok: false })),
  );
  const server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const url = `http://127.0.0.1:${(server.address() as { port: number }).port}/pin`;
  const check = async (correct: boolean) => {
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ correct }) });
    await res.text();
    await new Promise((r) => setTimeout(r, 5)); // let the "finish" refund run
    return res.status;
  };
  try {
    await run(check);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

beforeAll(() => mswServer.close());
afterAll(() => mswServer.listen({ onUnhandledRequest: "error" }));
beforeEach(() => resetRateLimitStateForTests());
afterEach(() => resetRateLimitStateForTests());

describe("rateLimit refundSuccessfulRequests (parental PIN)", () => {
  it("never throttles a correct PIN, however often it is entered", async () => {
    await withApp({ refund: true }, async (check) => {
      for (let i = 0; i < 12; i += 1) expect(await check(true)).toBe(200);
    });
  });

  it("still lets a correct PIN through after a few typos", async () => {
    await withApp({ refund: true }, async (check) => {
      for (let i = 0; i < 4; i += 1) expect(await check(false)).toBe(401);
      for (let i = 0; i < 6; i += 1) expect(await check(true)).toBe(200);
    });
  });

  it("still blocks brute force: the 6th attempt after 5 wrong PINs is 429, even if correct", async () => {
    await withApp({ refund: true }, async (check) => {
      for (let i = 0; i < 5; i += 1) expect(await check(false)).toBe(401);
      expect(await check(true)).toBe(429);
    });
  });

  it("without the option, successes still count (control)", async () => {
    await withApp({ refund: false }, async (check) => {
      for (let i = 0; i < 5; i += 1) expect(await check(true)).toBe(200);
      expect(await check(true)).toBe(429);
    });
  });
});
