/** @vitest-environment node */
import express from "express";
import http from "node:http";
import type { Server } from "node:http";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { server as mswServer } from "../test/setup";
import { MemoryStorage, resetStorageForTests } from "./storage";
import { registerPhase4Routes } from "./registerPhase4Routes";
import * as crisisAlerts from "./crisisAlerts";
import { SUPPRESSION_AFTER_RESOLUTION } from "./crisisEngine";
import * as crisisEngine from "./crisisEngine";

// D-8: pass-through, so the SOS follow-up evaluation can be observed; every other test runs the real engine.
vi.mock("./crisisEngine", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./crisisEngine")>();
  return { ...actual, runCrisisEvaluationForChild: vi.fn(actual.runCrisisEvaluationForChild) };
});
import { SUPERSEDED_NOTE } from "./crisisHumanSignal";
import * as behaviorPhase3 from "./behaviorPhase3";
import * as crisisEmail from "./crisisEmail";
import { syntheticEmail } from "@shared/synthetics/email";

type JsonRequest = {
  method: string;
  path: string;
  body?: unknown;
};

type JsonResponse = {
  status: number;
  json: Record<string, unknown>;
};

async function withCrisisApp(
  storage: MemoryStorage,
  sessionUser: { id: number; email: string; name: string; role?: string },
  run: (request: (req: JsonRequest) => Promise<JsonResponse>) => Promise<void>,
) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as express.Request & { sessionUser: typeof sessionUser }).sessionUser = sessionUser;
    next();
  });
  registerPhase4Routes(app, storage);

  const server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const { port } = server.address() as { port: number };

  const request = async ({ method, path, body }: JsonRequest): Promise<JsonResponse> => {
    return new Promise((resolve, reject) => {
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
          res.on("data", (chunk) => chunks.push(chunk));
          res.on("end", () => {
            const text = Buffer.concat(chunks).toString("utf8");
            resolve({
              status: res.statusCode ?? 0,
              json: text ? (JSON.parse(text) as Record<string, unknown>) : {},
            });
          });
        },
      );
      req.on("error", reject);
      if (payload) req.write(payload);
      req.end();
    });
  };

  try {
    await run(request);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
}

async function seedCaregiverChild(storage: MemoryStorage) {
  const caregiver = await storage.createUser({
    email: "caregiver@example.com",
    passwordHash: "x",
    name: "Caregiver",
    role: "caregiver",
  } as Parameters<MemoryStorage["createUser"]>[0]);
  const child = await storage.createChildProfile({
    userId: caregiver.id,
    name: "Kid",
    avatar: "a.png",
    theme: "calm",
    complexityLevel: 1,
    interfaceType: "hybrid",
  });
  return { caregiver, child };
}

beforeAll(() => {
  mswServer.close();
});

afterAll(() => {
  mswServer.listen({ onUnhandledRequest: "error" });
});

beforeEach(() => {
  resetStorageForTests();
  vi.spyOn(crisisAlerts, "deliverCrisisAlert").mockResolvedValue(undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("POST /api/crisis/sos", () => {
  it("creates a new SOS event with 201", async () => {
    const storage = new MemoryStorage();
    const { caregiver, child } = await seedCaregiverChild(storage);

    await withCrisisApp(storage, { ...caregiver, role: "caregiver" }, async (request) => {
      const res = await request({
        method: "POST",
        path: "/api/crisis/sos",
        body: { childId: child.id },
      });
      expect(res.status).toBe(201);
      expect(res.json.isDuplicate).toBe(false);
      expect(res.json.severity).toBe("urgent");
      expect(crisisAlerts.deliverCrisisAlert).toHaveBeenCalledTimes(1);
      expect(crisisAlerts.deliverCrisisAlert).toHaveBeenCalledWith(
        expect.objectContaining({ childId: child.id, triggerType: "caregiver_sos" }),
        storage,
      );
    });
  });

  it("returns deliverySummary with queued email after delivery rows are inserted", async () => {
    vi.restoreAllMocks();
    vi.spyOn(crisisEmail, "sendCrisisAlertEmail").mockResolvedValue({ ok: true });

    const storage = new MemoryStorage();
    const { caregiver, child } = await seedCaregiverChild(storage);

    await withCrisisApp(storage, { ...caregiver, role: "caregiver" }, async (request) => {
      const res = await request({
        method: "POST",
        path: "/api/crisis/sos",
        body: { childId: child.id },
      });
      expect(res.status).toBe(201);
      const summary = res.json.deliverySummary as { inApp: string; email: string };
      expect(summary.inApp).toBe("pending");
      // Rows exist after await deliverCrisisAlert (not not_configured); email may be delivered if send mock succeeds.
      expect(summary.email).not.toBe("not_configured");
      expect(summary.email).not.toBe("not_sent");
    });
  });

  it('a synthetic household\'s alert reports email "not_sent", never "pending" (no email is queued)', async () => {
    vi.restoreAllMocks();
    const send = vi.spyOn(crisisEmail, "sendCrisisAlertEmail").mockResolvedValue({ ok: true });
    const storage = new MemoryStorage();
    const caregiver = await storage.createUser({
      email: syntheticEmail("SU-950"),
      passwordHash: "x",
      name: "Synthetic",
      role: "caregiver",
    } as Parameters<MemoryStorage["createUser"]>[0]);
    const child = await storage.createChildProfile({
      userId: caregiver.id,
      name: "Kid",
      avatar: "a.png",
      theme: "calm",
      complexityLevel: 1,
      interfaceType: "hybrid",
    });

    await withCrisisApp(storage, { ...caregiver, role: "caregiver" }, async (request) => {
      const res = await request({ method: "POST", path: "/api/crisis/sos", body: { childId: child.id } });
      expect(res.status).toBe(201);
      expect(res.json.deliverySummary).toEqual({ inApp: "pending", email: "not_sent" });
    });
    const eventId = (await storage.listCrisisEventsForChild(child.id))[0]?.id;
    const rows = eventId ? await storage.listCrisisAlertDeliveriesForRecipient(eventId, caregiver.id) : [];
    expect(rows.map((r) => r.channel)).toEqual(["in_app"]);
    expect(send).not.toHaveBeenCalled();
  });

  it("returns isDuplicate when an open SOS exists", async () => {
    const storage = new MemoryStorage();
    const { caregiver, child } = await seedCaregiverChild(storage);
    await storage.insertCrisisEvent({
      childId: child.id,
      triggerType: "caregiver_sos",
      severity: "urgent",
      triggerPayload: {},
    });

    await withCrisisApp(storage, { ...caregiver, role: "caregiver" }, async (request) => {
      const res = await request({
        method: "POST",
        path: "/api/crisis/sos",
        body: { childId: child.id },
      });
      expect(res.status).toBe(200);
      expect(res.json.isDuplicate).toBe(true);
    });
  });

  it("closes an escalated SOS as superseded and sends a new one (2.5: an old alert never swallows a new call)", async () => {
    const storage = new MemoryStorage();
    const { caregiver, child } = await seedCaregiverChild(storage);
    const event = await storage.insertCrisisEvent({
      childId: child.id,
      triggerType: "caregiver_sos",
      severity: "urgent",
      triggerPayload: {},
    });
    await storage.updateCrisisEventStatus(event.id, {
      status: "escalated",
      escalatedAt: new Date(),
      escalatedBy: caregiver.id,
    });

    await withCrisisApp(storage, { ...caregiver, role: "caregiver" }, async (request) => {
      const res = await request({
        method: "POST",
        path: "/api/crisis/sos",
        body: { childId: child.id },
      });
      expect(res.status).toBe(201);
      expect(res.json.isDuplicate).toBe(false);
      expect(res.json.eventId).not.toBe(event.id);
      expect(crisisAlerts.deliverCrisisAlert).toHaveBeenCalledTimes(1);
    });

    const old = await storage.getCrisisEvent(event.id);
    expect(old).toMatchObject({ status: "resolved", resolutionNote: SUPERSEDED_NOTE });
  });

  it("records and delivers urgent SOS without waiting for the behaviour pipeline (SAF-01)", async () => {
    vi.spyOn(behaviorPhase3, "loadBehaviorRecommendations").mockImplementation(() => new Promise(() => {}));

    const storage = new MemoryStorage();
    const { caregiver, child } = await seedCaregiverChild(storage);

    await withCrisisApp(storage, { ...caregiver, role: "caregiver" }, async (request) => {
      const res = await Promise.race([
        request({ method: "POST", path: "/api/crisis/sos", body: { childId: child.id } }),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error("SOS waited for BLM")), 250)),
      ]);
      expect(res.status).toBe(201);
      expect(res.json.isDuplicate).toBe(false);
      expect(res.json.severity).toBe("urgent");
    });

    const open = await storage.getOpenCrisisEvent(child.id, "caregiver_sos");
    expect(open).toMatchObject({ triggerType: "caregiver_sos", severity: "urgent" });
    expect(crisisAlerts.deliverCrisisAlert).toHaveBeenCalledTimes(1);
  });

  it("fires SOS even when a suppression rule exists for caregiver_sos (2.5: a person is never suppressed)", async () => {
    const storage = new MemoryStorage();
    const { caregiver, child } = await seedCaregiverChild(storage);
    await storage.upsertCrisisSuppressionRule({
      childId: child.id,
      triggerType: "caregiver_sos",
      suppressedUntil: new Date(Date.now() + 24 * 60 * 60 * 1000),
    });

    await withCrisisApp(storage, { ...caregiver, role: "caregiver" }, async (request) => {
      const res = await request({
        method: "POST",
        path: "/api/crisis/sos",
        body: { childId: child.id },
      });
      expect(res.status).toBe(201);
      expect(res.json.isSuppressed).toBeUndefined();
      expect(crisisAlerts.deliverCrisisAlert).toHaveBeenCalledTimes(1);
    });

    expect(await storage.getOpenCrisisEvent(child.id, "caregiver_sos")).toMatchObject({ status: "open" });
  });
});

describe("POST /api/crisis/child-signal", () => {
  it("fires child_safety_signal for registered safety tiles", async () => {
    const storage = new MemoryStorage();
    const { caregiver, child } = await seedCaregiverChild(storage);

    await withCrisisApp(storage, { ...caregiver, role: "caregiver" }, async (request) => {
      const res = await request({
        method: "POST",
        path: "/api/crisis/child-signal",
        body: { childId: child.id, boardId: "mental-health", tileId: "not-safe" },
      });
      expect(res.status).toBe(201);
      expect(res.json.isDuplicate).toBe(false);
      expect(crisisAlerts.deliverCrisisAlert).toHaveBeenCalledTimes(1);
      expect(crisisAlerts.deliverCrisisAlert).toHaveBeenCalledWith(
        expect.objectContaining({ childId: child.id, triggerType: "child_safety_signal" }),
        storage,
      );
    });

    const open = await storage.getOpenCrisisEvent(child.id, "child_safety_signal");
    expect(open).toMatchObject({ childId: child.id, triggerType: "child_safety_signal", status: "open" });
  });

  it("refuses the removed Abuse, Trauma and Suicide tiles and raises no alert (TALK-3)", async () => {
    const storage = new MemoryStorage();
    const { caregiver, child } = await seedCaregiverChild(storage);

    await withCrisisApp(storage, { ...caregiver, role: "caregiver" }, async (request) => {
      for (const tileId of ["abuse", "trauma", "suicide"]) {
        const res = await request({ method: "POST", path: "/api/crisis/child-signal", body: { childId: child.id, boardId: "mental-health", tileId } });
        expect(res.status, tileId).toBe(400);
      }
      expect(crisisAlerts.deliverCrisisAlert).not.toHaveBeenCalled();
    });
    expect(await storage.getOpenCrisisEvent(child.id, "child_safety_signal")).toBeFalsy();
  });

  it("rejects non-safety tiles", async () => {
    const storage = new MemoryStorage();
    const { caregiver, child } = await seedCaregiverChild(storage);

    await withCrisisApp(storage, { ...caregiver, role: "caregiver" }, async (request) => {
      const res = await request({
        method: "POST",
        path: "/api/crisis/child-signal",
        body: { childId: child.id, boardId: "mental-health", tileId: "safe" },
      });
      expect(res.status).toBe(400);
    });
  });

  it("tells the child only that the message was recorded, even when delivery fails (P0-4)", async () => {
    const storage = new MemoryStorage();
    const { caregiver, child } = await seedCaregiverChild(storage);
    vi.mocked(crisisAlerts.deliverCrisisAlert).mockRejectedValueOnce(new Error("mail down"));
    vi.spyOn(console, "error").mockImplementation(() => {});

    await withCrisisApp(storage, { ...caregiver, role: "caregiver" }, async (request) => {
      const res = await request({
        method: "POST",
        path: "/api/crisis/child-signal",
        body: { childId: child.id, boardId: "mental-health", tileId: "not-safe" },
      });
      expect(res.status).toBe(201);
      expect(res.json.message).toBe("Your message was recorded for your grown-up.");
      expect(String(res.json.message)).not.toMatch(/notified|on the way/i);
    });
  });

  it("fires child-signal even when a suppression rule exists (2.5: a child's safety tile is never suppressed)", async () => {
    const storage = new MemoryStorage();
    const { caregiver, child } = await seedCaregiverChild(storage);
    await storage.upsertCrisisSuppressionRule({
      childId: child.id,
      triggerType: "child_safety_signal",
      suppressedUntil: new Date(Date.now() + 12 * 60 * 60 * 1000),
    });

    await withCrisisApp(storage, { ...caregiver, role: "caregiver" }, async (request) => {
      const res = await request({
        method: "POST",
        path: "/api/crisis/child-signal",
        body: { childId: child.id, boardId: "mental-health", tileId: "not-safe" },
      });
      expect(res.status).toBe(201);
      expect(res.json.isSuppressed).toBeUndefined();
      expect(crisisAlerts.deliverCrisisAlert).toHaveBeenCalledTimes(1);
    });

    expect(await storage.getOpenCrisisEvent(child.id, "child_safety_signal")).toMatchObject({ status: "open" });
  });
});

describe("GET /api/crisis/events", () => {
  it("includes open, acknowledged, and escalated; excludes resolved", async () => {
    const storage = new MemoryStorage();
    const { caregiver, child } = await seedCaregiverChild(storage);

    // One open SOS per child at a time (idx_ce_one_open_per_trigger), so the resolved one comes first.
    const resolved = await storage.insertCrisisEvent({
      childId: child.id,
      triggerType: "caregiver_sos",
      severity: "urgent",
      triggerPayload: {},
    });
    await storage.updateCrisisEventStatus(resolved.id, {
      status: "resolved",
      resolvedAt: new Date(),
      resolvedBy: caregiver.id,
    });
    const open = await storage.insertCrisisEvent({
      childId: child.id,
      triggerType: "caregiver_sos",
      severity: "urgent",
      triggerPayload: {},
    });
    const ack = await storage.insertCrisisEvent({
      childId: child.id,
      triggerType: "pattern_threshold",
      severity: "warning",
      triggerPayload: {},
    });
    await storage.updateCrisisEventStatus(ack.id, {
      status: "acknowledged",
      acknowledgedAt: new Date(),
      acknowledgedBy: caregiver.id,
    });
    const esc = await storage.insertCrisisEvent({
      childId: child.id,
      triggerType: "recommendation_neglect",
      severity: "warning",
      triggerPayload: {},
    });
    await storage.updateCrisisEventStatus(esc.id, {
      status: "escalated",
      escalatedAt: new Date(),
      escalatedBy: caregiver.id,
    });

    await withCrisisApp(storage, { ...caregiver, role: "caregiver" }, async (request) => {
      const res = await request({
        method: "GET",
        path: `/api/crisis/events?childId=${child.id}`,
      });
      expect(res.status).toBe(200);
      const openIds = (res.json.open as Array<{ id: number }>).map((e) => e.id).sort();
      expect(openIds).toEqual([open.id, ack.id, esc.id].sort());
      const recentIds = (res.json.recent as Array<{ id: number }>).map((e) => e.id);
      expect(recentIds).toContain(resolved.id);
    });
  });
});

// D-4 (crisis audit F2): the banner shows the first open alert; a newer warning must never hide an older critical one.
describe("GET /api/crisis/events orders open alerts by importance", () => {
  it("critical first, then person-raised, then newest; a newer warning comes after an older child safety signal", async () => {
    const storage = new MemoryStorage();
    const { caregiver, child } = await seedCaregiverChild(storage);
    const safety = await storage.insertCrisisEvent({ childId: child.id, triggerType: "child_safety_signal", severity: "critical", triggerPayload: {} });
    const pattern = await storage.insertCrisisEvent({ childId: child.id, triggerType: "pattern_threshold", severity: "urgent", triggerPayload: {} });
    const sos = await storage.insertCrisisEvent({ childId: child.id, triggerType: "caregiver_sos", severity: "urgent", triggerPayload: {} });
    // A second system-raised trigger: one child can't hold two open pattern_threshold events (idx_ce_one_open_per_trigger).
    const warning = await storage.insertCrisisEvent({ childId: child.id, triggerType: "recommendation_neglect", severity: "warning", triggerPayload: {} });
    // Fired in this order: safety (oldest) … warning (newest).
    const t0 = Date.now() - 60_000;
    for (const [i, e] of [safety, pattern, sos, warning].entries()) (e as { firedAt: Date }).firedAt = new Date(t0 + i * 1000);

    await withCrisisApp(storage, { ...caregiver, role: "caregiver" }, async (request) => {
      const res = await request({ method: "GET", path: `/api/crisis/events?childId=${child.id}` });
      expect(res.status).toBe(200);
      expect((res.json.open as Array<{ id: number }>).map((e) => e.id)).toEqual([safety.id, sos.id, pattern.id, warning.id]);
    });
  });
});

describe("GET /api/crisis/health", () => {
  it("returns ok status when there are no open events or delivery failures", async () => {
    const storage = new MemoryStorage();
    const { caregiver, child } = await seedCaregiverChild(storage);
    for (let i = 0; i < 2; i++) {
      await storage.insertCrisisSignalSnapshot({
        childId: child.id,
        source: "sweep",
        windowDays: 28,
        patternIds: [],
        actionPatternIds: [],
        recommendationIds: [],
        abcEventCount: 0,
        tabletSummary: {},
      });
    }

    await withCrisisApp(storage, { ...caregiver, role: "caregiver" }, async (request) => {
      const res = await request({ method: "GET", path: `/api/crisis/health?childId=${child.id}` });
      expect(res.status).toBe(200);
      expect(res.json.status).toBe("ok");
      expect((res.json.openEvents as { total: number }).total).toBe(0);
      expect(res.json.deliveries).toEqual({ pending: 0, failed: 0, failedPermanent: 0 });
      expect(res.json.evaluation).toMatchObject({ triggeredCount: 0 });
      const checks = res.json.checks as Array<{ name: string; status: string }>;
      expect(checks.find((c) => c.name === "open_events")?.status).toBe("ok");
      expect(checks.find((c) => c.name === "delivery")?.status).toBe("ok");
    });
  });

  it("returns action_required when a critical event has a permanently-failed delivery", async () => {
    const storage = new MemoryStorage();
    const { caregiver, child } = await seedCaregiverChild(storage);
    const event = await storage.insertCrisisEvent({
      childId: child.id,
      triggerType: "caregiver_sos",
      severity: "critical",
      triggerPayload: {},
    });
    await storage.insertCrisisAlertDelivery({
      crisisEventId: event.id,
      recipientId: caregiver.id,
      channel: "in_app",
      status: "pending",
    });
    await storage.insertCrisisAlertDelivery({
      crisisEventId: event.id,
      recipientId: caregiver.id,
      channel: "email",
      status: "failed_permanent",
      attemptCount: 4,
    });

    await withCrisisApp(storage, { ...caregiver, role: "caregiver" }, async (request) => {
      const res = await request({ method: "GET", path: `/api/crisis/health?childId=${child.id}` });
      expect(res.status).toBe(200);
      expect(res.json.status).toBe("action_required");
      expect((res.json.openEvents as { total: number; critical: number }).total).toBe(1);
      expect((res.json.openEvents as { total: number; critical: number }).critical).toBe(1);
      expect((res.json.deliveries as { failedPermanent: number }).failedPermanent).toBe(1);
      expect(res.json.evaluation).toMatchObject({ triggeredCount: 0 });
      const checkNames = (res.json.checks as Array<{ name: string }>).map((c) => c.name);
      expect(checkNames).toEqual([
        "open_events",
        "delivery",
        "signal_snapshots",
        "suppression",
        "engine_evaluation",
      ]);
    });
  });
});

describe("crisis transitions", () => {
  it("acknowledges open → acknowledged", async () => {
    const storage = new MemoryStorage();
    const { caregiver, child } = await seedCaregiverChild(storage);
    const event = await storage.insertCrisisEvent({
      childId: child.id,
      triggerType: "caregiver_sos",
      severity: "urgent",
      triggerPayload: {},
    });

    await withCrisisApp(storage, { ...caregiver, role: "caregiver" }, async (request) => {
      const res = await request({
        method: "POST",
        path: `/api/crisis/events/${event.id}/acknowledge`,
        body: {},
      });
      expect(res.status).toBe(200);
      expect(res.json.newStatus).toBe("acknowledged");
    });
  });

  it("escalates acknowledged → escalated", async () => {
    const storage = new MemoryStorage();
    const { caregiver, child } = await seedCaregiverChild(storage);
    const event = await storage.insertCrisisEvent({
      childId: child.id,
      triggerType: "caregiver_sos",
      severity: "urgent",
      triggerPayload: {},
    });
    await storage.updateCrisisEventStatus(event.id, {
      status: "acknowledged",
      acknowledgedAt: new Date(),
      acknowledgedBy: caregiver.id,
    });

    await withCrisisApp(storage, { ...caregiver, role: "caregiver" }, async (request) => {
      const res = await request({
        method: "POST",
        path: `/api/crisis/events/${event.id}/escalate`,
        body: { handoffTo: "Partner" },
      });
      expect(res.status).toBe(200);
      expect(res.json.newStatus).toBe("escalated");
    });
  });

  // D-3 (crisis audit F1): the banner offers "Get help" on an open alert; it used to answer 409 "Failed".
  it("escalates open → escalated ('Get help' in the first moments) and records the acknowledgement", async () => {
    const storage = new MemoryStorage();
    const { caregiver, child } = await seedCaregiverChild(storage);
    const event = await storage.insertCrisisEvent({
      childId: child.id,
      triggerType: "caregiver_sos",
      severity: "urgent",
      triggerPayload: {},
    });

    await withCrisisApp(storage, { ...caregiver, role: "caregiver" }, async (request) => {
      const res = await request({
        method: "POST",
        path: `/api/crisis/events/${event.id}/escalate`,
        body: { handoffTo: "Partner" },
      });
      expect(res.status).toBe(200);
      expect(res.json.newStatus).toBe("escalated");
    });
    const stored = (await storage.getCrisisEvent(event.id))!;
    expect(stored.status).toBe("escalated");
    expect(stored.escalatedBy).toBe(caregiver.id);
    expect(stored.acknowledgedBy).toBe(caregiver.id);
    expect(stored.acknowledgedAt).toBeInstanceOf(Date);
  });

  it("still refuses to escalate a resolved alert (409 INVALID_TRANSITION)", async () => {
    const storage = new MemoryStorage();
    const { caregiver, child } = await seedCaregiverChild(storage);
    const event = await storage.insertCrisisEvent({ childId: child.id, triggerType: "caregiver_sos", severity: "urgent", triggerPayload: {} });
    await storage.updateCrisisEventStatus(event.id, { status: "resolved", resolvedAt: new Date(), resolvedBy: caregiver.id });

    await withCrisisApp(storage, { ...caregiver, role: "caregiver" }, async (request) => {
      const res = await request({ method: "POST", path: `/api/crisis/events/${event.id}/escalate`, body: { handoffTo: "Partner" } });
      expect(res.status).toBe(409);
      expect((res.json.error as { code: string }).code).toBe("INVALID_TRANSITION");
    });
  });

  it("resolves a caregiver SOS without suppressing the next one", async () => {
    const storage = new MemoryStorage();
    const { caregiver, child } = await seedCaregiverChild(storage);
    const event = await storage.insertCrisisEvent({
      childId: child.id,
      triggerType: "caregiver_sos",
      severity: "urgent",
      triggerPayload: {},
    });
    await storage.updateCrisisEventStatus(event.id, {
      status: "escalated",
      escalatedAt: new Date(),
      escalatedBy: caregiver.id,
    });

    await withCrisisApp(storage, { ...caregiver, role: "caregiver" }, async (request) => {
      const res = await request({
        method: "POST",
        path: `/api/crisis/events/${event.id}/resolve`,
        body: { resolutionNote: "All safe" },
      });
      expect(res.status).toBe(200);
      expect(res.json.newStatus).toBe("resolved");
      expect(res.json.suppressedUntil).toBeNull();
    });

    const rules = await storage.getCrisisSuppressionRules(child.id);
    expect(rules.some((r) => r.triggerType === "caregiver_sos")).toBe(false);
  });

  it("resolves an engine pattern alert and suppresses that trigger for its cooldown", async () => {
    const storage = new MemoryStorage();
    const { caregiver, child } = await seedCaregiverChild(storage);
    const event = await storage.insertCrisisEvent({
      childId: child.id,
      triggerType: "pattern_threshold",
      severity: "urgent",
      triggerPayload: {},
    });

    await withCrisisApp(storage, { ...caregiver, role: "caregiver" }, async (request) => {
      const before = Date.now();
      const res = await request({
        method: "POST",
        path: `/api/crisis/events/${event.id}/resolve`,
        body: { resolutionNote: "Reviewed with BCBA" },
      });
      const after = Date.now();
      expect(res.status).toBe(200);
      // Suppression lasts the configured cooldown for this trigger, from the moment of resolving.
      const windowMs = SUPPRESSION_AFTER_RESOLUTION.pattern_threshold * 60 * 60 * 1000;
      const until = Date.parse(res.json.suppressedUntil as string);
      expect(until).toBeGreaterThanOrEqual(before + windowMs);
      expect(until).toBeLessThanOrEqual(after + windowMs);
    });

    const rules = await storage.getCrisisSuppressionRules(child.id);
    expect(rules.some((r) => r.triggerType === "pattern_threshold")).toBe(true);
  });
});

describe("crisis transitions: who may change an alert (2.5, F-2)", () => {
  it.each(["acknowledge", "escalate", "resolve"])("a linked therapist gets 403 on %s and the alert is unchanged", async (action) => {
    const storage = new MemoryStorage();
    const { caregiver, child } = await seedCaregiverChild(storage);
    const therapist = await storage.createUser({ email: "bcba@example.com", passwordHash: "x", name: "BCBA", role: "therapist" } as Parameters<MemoryStorage["createUser"]>[0]);
    await storage.createTherapistChildLink({ therapistId: therapist.id, childId: child.id, caregiverId: caregiver.id, inviteId: 1 });
    const event = await storage.insertCrisisEvent({ childId: child.id, triggerType: "child_safety_signal", severity: "critical", triggerPayload: {} });

    await withCrisisApp(storage, { ...therapist, role: "therapist" }, async (request) => {
      const body = action === "escalate" ? { handoffTo: "911" } : {};
      const res = await request({ method: "POST", path: `/api/crisis/events/${event.id}/${action}`, body });
      expect(res.status).toBe(403);
    });
    expect(await storage.getCrisisEvent(event.id)).toMatchObject({ status: "open", acknowledgedBy: null, resolvedBy: null });
  });

  it("the caregiver's acknowledge note is kept on the event", async () => {
    const storage = new MemoryStorage();
    const { caregiver, child } = await seedCaregiverChild(storage);
    const event = await storage.insertCrisisEvent({ childId: child.id, triggerType: "caregiver_sos", severity: "urgent", triggerPayload: {} });
    await withCrisisApp(storage, { ...caregiver, role: "caregiver" }, async (request) => {
      const res = await request({ method: "POST", path: `/api/crisis/events/${event.id}/acknowledge`, body: { note: "On my way home" } });
      expect(res.status).toBe(200);
    });
    expect((await storage.getCrisisEvent(event.id))?.triggerPayload).toMatchObject({ acknowledgeNote: "On my way home" });
  });

  it("a repeat child safety press within 10 minutes of an unacknowledged alert joins it, with a message for the child", async () => {
    const storage = new MemoryStorage();
    const { caregiver, child } = await seedCaregiverChild(storage);
    const event = await storage.insertCrisisEvent({ childId: child.id, triggerType: "child_safety_signal", severity: "critical", triggerPayload: {} });
    await withCrisisApp(storage, { ...caregiver, role: "caregiver" }, async (request) => {
      const res = await request({ method: "POST", path: "/api/crisis/child-signal", body: { childId: child.id, boardId: "mental-health", tileId: "not-safe" } });
      expect(res.status).toBe(200);
      expect(res.json).toMatchObject({ isDuplicate: true, eventId: event.id, message: "Your message is already recorded for your grown-up." });
      expect(crisisAlerts.deliverCrisisAlert).not.toHaveBeenCalled();
    });
  });
});

describe("POST /api/crisis/events/:id/viewed", () => {
  it("marks in_app delivery as delivered for session user", async () => {
    const storage = new MemoryStorage();
    const { caregiver, child } = await seedCaregiverChild(storage);
    const event = await storage.insertCrisisEvent({
      childId: child.id,
      triggerType: "caregiver_sos",
      severity: "urgent",
      triggerPayload: {},
    });
    await storage.insertCrisisAlertDelivery({
      crisisEventId: event.id,
      recipientId: caregiver.id,
      channel: "in_app",
      status: "pending",
    });

    await withCrisisApp(storage, { ...caregiver, role: "caregiver" }, async (request) => {
      const res = await request({
        method: "POST",
        path: `/api/crisis/events/${event.id}/viewed`,
      });
      expect(res.status).toBe(200);
      expect(res.json.viewed).toBe(true);
    });

    const deliveries = await storage.listCrisisAlertDeliveriesForRecipient(event.id, caregiver.id);
    expect(deliveries.find((d) => d.channel === "in_app")?.status).toBe("delivered");
  });
});

// D-8 (crisis audit F3): an engine alert raised by the SOS's own follow-up evaluation must be delivered; it used to
// be inserted with no delivery, and later sweeps skip an alert that is already open.
describe("POST /api/crisis/sos follow-up evaluation", () => {
  it("runs the follow-up evaluation with delivery, so any alert it raises reaches the caregiver", async () => {
    const storage = new MemoryStorage();
    const { caregiver, child } = await seedCaregiverChild(storage);
    const evaluate = vi.mocked(crisisEngine.runCrisisEvaluationForChild);
    evaluate.mockClear();
    evaluate.mockImplementationOnce(async () => 0);

    await withCrisisApp(storage, { ...caregiver, role: "caregiver" }, async (request) => {
      const res = await request({ method: "POST", path: "/api/crisis/sos", body: { childId: child.id } });
      expect(res.status).toBe(201);
    });

    await vi.waitFor(() => expect(evaluate).toHaveBeenCalledWith(storage, child.id, "manual_sos", expect.any(Function)));
    // The callback the route passed delivers the engine's alert like any other.
    const onEvent = evaluate.mock.calls.find((c) => c[2] === "manual_sos")![3] as (e: unknown) => Promise<void>;
    const engineAlert = await storage.insertCrisisEvent({ childId: child.id, triggerType: "pattern_threshold", severity: "urgent", triggerPayload: {} });
    vi.mocked(crisisAlerts.deliverCrisisAlert).mockClear();
    await onEvent(engineAlert);
    expect(crisisAlerts.deliverCrisisAlert).toHaveBeenCalledWith(expect.objectContaining({ id: engineAlert.id }), storage);
  });
});
