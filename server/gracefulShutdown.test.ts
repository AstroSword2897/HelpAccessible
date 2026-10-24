/** @vitest-environment node */
/**
 * MI-4: SIGTERM drains in-flight requests before background work stops and the process exits.
 * Uses a real HTTP server on an ephemeral port. See docs/backlog/MI-4-sigterm-drain.md §5.
 */
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { server as mswServer } from "../test/setup";
import { EventEmitter } from "node:events";
import { createGracefulShutdown, installShutdownSignals, notReadyDelayFromEnv } from "./gracefulShutdown";

const servers: http.Server[] = [];

async function startServer(handler: http.RequestListener): Promise<{ server: http.Server; port: number }> {
  const server = http.createServer(handler);
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { server, port: (server.address() as AddressInfo).port };
}

function get(port: number): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    http
      .get({ host: "127.0.0.1", port, path: "/", agent: false }, (res) => {
        let body = "";
        res.on("data", (c) => (body += c));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, body }));
      })
      .on("error", reject);
  });
}

// Real sockets: MSW would intercept them.
beforeAll(() => mswServer.close());
afterAll(() => mswServer.listen({ onUnhandledRequest: "error" }));

afterEach(() => {
  for (const s of servers.splice(0)) {
    s.closeAllConnections?.();
    s.close();
  }
});

describe("createGracefulShutdown (MI-4)", () => {
  it("lets a request in progress finish, refuses new connections, then runs the steps in order", async () => {
    const events: string[] = [];
    const { server, port } = await startServer((_req, res) => {
      setTimeout(() => {
        res.end("done");
        events.push("request finished");
      }, 300);
    });
    const shutdown = createGracefulShutdown({
      server,
      drainTimeoutMs: 5_000,
      steps: [
        { name: "relay", run: async () => void events.push("relay") },
        { name: "otel", run: async () => void events.push("otel") },
        { name: "pool", run: async () => void events.push("pool") },
      ],
      log: () => undefined,
    });

    const inFlight = get(port);
    await new Promise((r) => setTimeout(r, 50));
    const stopping = shutdown();
    await new Promise((r) => setTimeout(r, 20));

    await expect(get(port)).rejects.toThrow();
    await expect(inFlight).resolves.toEqual({ status: 200, body: "done" });
    await stopping;
    // Background work stops only after the request in progress has finished.
    expect(events).toEqual(["request finished", "relay", "otel", "pool"]);
  });

  it("cuts off a request that never ends at the drain timeout, so shutdown finishes", async () => {
    const { server, port } = await startServer(() => {
      /* never responds */
    });
    const logs: string[] = [];
    const shutdown = createGracefulShutdown({ server, drainTimeoutMs: 200, steps: [], log: (m) => logs.push(m) });

    const hung = get(port).catch((e: Error) => e);
    await new Promise((r) => setTimeout(r, 50));
    const started = Date.now();
    await shutdown();

    expect(Date.now() - started).toBeLessThan(2_000);
    expect(await hung).toBeInstanceOf(Error);
    expect(logs.some((m) => /forced closed/i.test(m))).toBe(true);
  });

  it("runs every step even when one throws", async () => {
    const { server } = await startServer((_req, res) => res.end());
    const ran: string[] = [];
    const shutdown = createGracefulShutdown({
      server,
      drainTimeoutMs: 1_000,
      steps: [
        { name: "relay", run: async () => { throw new Error("relay stuck"); } },
        { name: "pool", run: async () => void ran.push("pool") },
      ],
      log: () => undefined,
    });

    await shutdown();

    expect(ran).toEqual(["pool"]);
  });

  it("a second signal does not start a second shutdown", async () => {
    const { server } = await startServer((_req, res) => res.end());
    let runs = 0;
    const shutdown = createGracefulShutdown({
      server,
      drainTimeoutMs: 1_000,
      steps: [{ name: "count", run: async () => void runs++ }],
      log: () => undefined,
    });

    await Promise.all([shutdown(), shutdown()]);
    await shutdown();

    expect(runs).toBe(1);
  });

  // Review of PR #226: the hourly/5-minute jobs kept firing during the drain and after the pool
  // closed. They stop first, so no new background work starts while requests finish.
  it("stops the recurring jobs before draining, so none fires during or after shutdown", async () => {
    let releaseRequest: () => void = () => undefined;
    const { server, port } = await startServer((_req, res) => {
      releaseRequest = () => res.end("done");
    });
    let ticks = 0;
    const interval = setInterval(() => void ticks++, 5);
    const shutdown = createGracefulShutdown({
      server,
      drainTimeoutMs: 1_000,
      intervals: [interval],
      steps: [],
      log: () => undefined,
    });

    const inFlight = get(port);
    await new Promise((r) => setTimeout(r, 20));
    const stopping = shutdown();
    const ticksAtSignal = ticks;
    await new Promise((r) => setTimeout(r, 40));
    expect(ticks).toBe(ticksAtSignal);

    releaseRequest();
    expect((await inFlight).body).toBe("done");
    await stopping;
    clearInterval(interval);
  });
});

describe("the not-ready grace delay (MI-4 §7)", () => {
  it("reports not ready at once but keeps accepting connections until the delay has passed", async () => {
    const events: string[] = [];
    const { server, port } = await startServer((_req, res) => res.end("ok"));
    const shutdown = createGracefulShutdown({
      server,
      drainTimeoutMs: 1_000,
      notReadyDelayMs: 300,
      onDraining: () => events.push("not ready"),
      steps: [],
      log: () => undefined,
    });

    const done = shutdown();
    await new Promise((r) => setTimeout(r, 50));
    expect(events).toEqual(["not ready"]);
    // The edge has not noticed yet, so it still sends a request: it must be served.
    expect((await get(port)).body).toBe("ok");

    await done;
    await expect(get(port)).rejects.toThrow();
  });

  it("with no delay it stops accepting straight away, as before", async () => {
    const { server, port } = await startServer((_req, res) => res.end("ok"));
    const shutdown = createGracefulShutdown({ server, drainTimeoutMs: 1_000, steps: [], log: () => undefined });
    await shutdown();
    await expect(get(port)).rejects.toThrow();
  });

  it.each([
    [undefined, 11_000],
    ["", 11_000],
    ["not a number", 11_000],
    ["0", 0],
    ["2500", 2_500],
    ["-5", 0],
    ["999999", 60_000],
  ])("SHUTDOWN_NOT_READY_DELAY_MS=%j is %i ms", (raw, expected) => {
    expect(notReadyDelayFromEnv(raw as string | undefined)).toBe(expected);
  });
});

describe("shutdown signals (MI-4 §7)", () => {
  it("a second signal neither starts another shutdown nor removes the handler", async () => {
    const proc = new EventEmitter();
    const logs: string[] = [];
    let release!: () => void;
    const shutdown = vi.fn(() => new Promise<void>((resolve) => (release = resolve)));
    const exit = vi.fn();
    installShutdownSignals({ proc, shutdown, exit, log: (m) => logs.push(m) });

    proc.emit("SIGTERM");
    proc.emit("SIGTERM");
    proc.emit("SIGINT");

    expect(shutdown).toHaveBeenCalledTimes(1);
    expect(proc.listenerCount("SIGTERM")).toBe(1);
    expect(proc.listenerCount("SIGINT")).toBe(1);
    expect(logs.filter((m) => m.includes("already in progress"))).toHaveLength(2);
    expect(exit).not.toHaveBeenCalled();

    release();
    await new Promise((r) => setTimeout(r, 0));
    expect(exit).toHaveBeenCalledWith(0);
  });
});
