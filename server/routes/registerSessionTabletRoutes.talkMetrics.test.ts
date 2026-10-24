/** @vitest-environment node */
/**
 * OBS-1 §2.1 (registry row 1): each Talk ingest request records one `talk.operations` and one
 * `talk.operation_duration` (seconds), labelled only by `operation` (tap, support, log) and `outcome`
 * (success 2xx, rejected 4xx, failure 5xx). A tablet request is `support` when every event in it is a
 * learner-support request.
 */
import { randomUUID } from "node:crypto";
import http from "node:http";
import type { Server } from "node:http";
import express from "express";
import { metrics } from "@opentelemetry/api";
import { MeterProvider, MetricReader } from "@opentelemetry/sdk-metrics";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { server as mswServer } from "../../test/setup";
import { resetStorageForTests, storage } from "../storage";
import { registerSessionTabletRoutes } from "./registerSessionTabletRoutes";

class CollectingReader extends MetricReader {
  protected async onForceFlush(): Promise<void> {}
  protected async onShutdown(): Promise<void> {}
}

type Point = { attributes: Record<string, unknown>; value: unknown };

async function points(reader: CollectingReader, name: string): Promise<{ unit: string; points: Point[] }> {
  const { resourceMetrics } = await reader.collect();
  const found = resourceMetrics.scopeMetrics.flatMap((s) => s.metrics).filter((m) => m.descriptor.name === name);
  return {
    unit: found[0]?.descriptor.unit ?? "",
    points: found.flatMap((m) => m.dataPoints.map((p) => ({ attributes: p.attributes, value: p.value }))),
  };
}

async function caregiverWithChild() {
  const user = await storage.createUser({ email: `tm-${randomUUID()}@example.com`, passwordHash: "h", name: "C", role: "caregiver" });
  const child = await storage.createChildProfile({
    userId: user.id,
    name: "Kid",
    avatar: "a.png",
    theme: "calm",
    complexityLevel: 1,
    interfaceType: "hybrid",
  });
  return { session: { id: user.id, email: user.email, name: user.name, role: "caregiver" as const }, childId: child.id };
}

async function post(session: { id: number; email: string; name: string }, path: string, body: unknown): Promise<number> {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as express.Request & { sessionUser: typeof session }).sessionUser = session;
    next();
  });
  registerSessionTabletRoutes(app);
  const server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const { port } = server.address() as { port: number };
  const payload = JSON.stringify(body);
  try {
    return await new Promise<number>((resolve, reject) => {
      const req = http.request(
        { hostname: "127.0.0.1", port, path, method: "POST",
          headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) } },
        (res) => {
          res.resume();
          // The metric is recorded when the response finishes; wait for the socket to close as well.
          res.on("end", () => setImmediate(() => resolve(res.statusCode ?? 0)));
        },
      );
      req.on("error", reject);
      req.end(payload);
    });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

const event = (eventType: string, payload: Record<string, unknown> = {}) => ({
  clientEventId: randomUUID(),
  eventType,
  payload,
  occurredAt: new Date().toISOString(),
});

describe("Talk ingest metrics (OBS-1 §2.1)", () => {
  const reader = new CollectingReader();

  beforeAll(() => {
    mswServer.close();
    metrics.setGlobalMeterProvider(new MeterProvider({ readers: [reader] }));
  });
  afterAll(() => {
    metrics.disable();
    mswServer.listen({ onUnhandledRequest: "error" });
  });
  beforeEach(() => resetStorageForTests());
  afterEach(() => vi.restoreAllMocks());

  it("labels each request by operation and outcome, and times it in seconds", async () => {
    const { session, childId } = await caregiverWithChild();

    expect(await post(session, "/api/tablet/events", { childId, events: [event("mode_switch")] })).toBe(201);
    expect(await post(session, "/api/tablet/events", { childId, events: [event("help_requested"), event("break_requested")] })).toBe(201);
    expect(await post(session, "/api/session-logs", { childId, eventType: "note", details: "fixture" })).toBe(201);
    expect(
      await post(session, "/api/tablet/events", { childId, events: [event("communication_tap", { boardId: "nope", tileId: "nope" })] }),
    ).toBe(400);
    vi.spyOn(storage, "ingestTabletEvents").mockRejectedValueOnce(new Error("database unavailable"));
    expect(await post(session, "/api/tablet/events", { childId, events: [event("mode_switch")] })).toBe(500);

    const operations = await points(reader, "talk.operations");
    const byLabels = Object.fromEntries(
      operations.points.map((p) => [`${p.attributes.operation}/${p.attributes.outcome}`, Number(p.value)]),
    );
    expect(byLabels).toEqual({ "tap/success": 1, "support/success": 1, "log/success": 1, "tap/rejected": 1, "tap/failure": 1 });
    expect(new Set(operations.points.flatMap((p) => Object.keys(p.attributes)))).toEqual(new Set(["operation", "outcome"]));

    const duration = await points(reader, "talk.operation_duration");
    expect(duration.unit).toBe("s");
    expect(duration.points.reduce((n, p) => n + (p.value as { count: number }).count, 0)).toBe(5);
  });
});
