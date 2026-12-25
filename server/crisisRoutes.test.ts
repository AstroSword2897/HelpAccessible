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

describe("SOS is removed (V1-13, 2026-12-24)", () => {
  it("POST /api/crisis/sos is gone: it answers 404, stores no alert and delivers nothing", async () => {
    const storage = new MemoryStorage();
    const { caregiver, child } = await seedCaregiverChild(storage);

    await withCrisisApp(storage, { ...caregiver, role: "caregiver" }, async (request) => {
      const res = await request({ method: "POST", path: "/api/crisis/sos", body: { childId: child.id, note: "help" } });
      expect(res.status).toBe(404);
    });
    expect(crisisAlerts.deliverCrisisAlert).not.toHaveBeenCalled();
    expect(await storage.getOpenCrisisEvent(child.id, "caregiver_sos")).toBeFalsy();
  });

  it("an SOS alert stored before the removal still lists, with its title", async () => {
    const storage = new MemoryStorage();
    const { caregiver, child } = await seedCaregiverChild(storage);
    const old = await storage.insertCrisisEvent({ childId: child.id, triggerType: "caregiver_sos", severity: "urgent", triggerPayload: { note: null } });

    await withCrisisApp(storage, { ...caregiver, role: "caregiver" }, async (request) => {
      const res = await request({ method: "GET", path: `/api/crisis/events?childId=${child.id}` });
      expect(res.status).toBe(200);
      const listed = [...res.json.open, ...res.json.recent].find((e: { id: number }) => e.id === old.id);
      expect(listed).toMatchObject({ triggerType: "caregiver_sos", title: "SOS: help requested" });
    });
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
        body: { childId: child.id, boardId: "mental-health", tileId: "suicide" },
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
        body: { childId: child.id, boardId: "mental-health", tileId: "suicide" },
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
        body: { childId: child.id, boardId: "mental-health", tileId: "suicide" },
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
      const res = await request({ method: "POST", path: "/api/crisis/child-signal", body: { childId: child.id, boardId: "mental-health", tileId: "suicide" } });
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
