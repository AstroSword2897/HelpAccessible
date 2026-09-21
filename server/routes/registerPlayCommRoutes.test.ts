/** @vitest-environment node */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import express from "express";
import http from "node:http";
import type { Server } from "node:http";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { server as mswServer } from "../../test/setup";
import { storage, resetStorageForTests, type MemoryStorage } from "../storage";
import { registerPlayCommRoutes } from "./registerPlayCommRoutes";
import { registerInstructionalSafetyRoutes } from "./registerInstructionalSafetyRoutes";
import {
  HELP_ME_SAY_MORE_EVENT_PREFIX,
  objectHasBannedPlayCommField,
} from "@shared/learn-and-play/play-comm";
import { api } from "@shared/routes";
import { DEFAULT_PLAYTIME_SETTINGS } from "@shared/learn-and-play/playtimeSettings";

type JsonResponse = { status: number; json: Record<string, unknown> };

async function withApp(
  sessionUser: { id: number; email: string; name: string; role?: "caregiver" | "therapist" } | null,
  run: (request: (method: string, path: string, body?: unknown) => Promise<JsonResponse>) => Promise<void>,
  env?: { enableLap?: string; withInstructionalRoutes?: boolean },
) {
  const prevEnable = process.env.ENABLE_LEARN_AND_PLAY;
  const prevNode = process.env.NODE_ENV;
  process.env.ENABLE_LEARN_AND_PLAY = env?.enableLap ?? "1";
  process.env.NODE_ENV = "test";

  const app = express();
  app.use(express.json());
  if (sessionUser) {
    app.use((req, _res, next) => {
      (req as express.Request & { sessionUser: typeof sessionUser }).sessionUser = sessionUser;
      next();
    });
  }
  registerPlayCommRoutes(app);
  if (env?.withInstructionalRoutes) registerInstructionalSafetyRoutes(app);

  const server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const { port } = server.address() as { port: number };

  const request = (method: string, path: string, body?: unknown): Promise<JsonResponse> =>
    new Promise((resolve, reject) => {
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
          res.on("data", (c) => chunks.push(c));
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

  try {
    await run(request);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
    process.env.NODE_ENV = prevNode;
    if (prevEnable === undefined) delete process.env.ENABLE_LEARN_AND_PLAY;
    else process.env.ENABLE_LEARN_AND_PLAY = prevEnable;
  }
}

async function seedCaregiverChild() {
  const mem = storage as MemoryStorage;
  const caregiver = await mem.createUser({
    email: `c-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`,
    passwordHash: "x",
    name: "Caregiver",
    role: "caregiver",
  } as Parameters<MemoryStorage["createUser"]>[0]);
  const child = await mem.createChildProfile({
    userId: caregiver.id,
    name: "Kid",
    avatar: "a.png",
    theme: "calm",
    complexityLevel: 1,
    interfaceType: "hybrid",
  });
  return { caregiver, child };
}

function childConfirmedSegment() {
  return {
    id: "seg-child",
    modality: "typed" as const,
    content: "hello",
    author: "child" as const,
    status: "confirmed" as const,
    capturedAt: new Date().toISOString(),
  };
}

function fourResponses() {
  return ["break", "help", "quiet", "space"].map((id, i) => ({
    id,
    label: id,
    enabledModalities: ["typed" as const],
    partnerResponse: `Acknowledge ${id}`,
    priority: i === 0 ? ("primary" as const) : ("secondary" as const),
  }));
}

beforeAll(() => {
  mswServer.close();
});

afterAll(() => {
  mswServer.listen({ onUnhandledRequest: "error" });
});

beforeEach(() => {
  resetStorageForTests();
});

afterEach(() => {
  resetStorageForTests();
});

describe("registerPlayCommRoutes", () => {
  it("returns FEATURE_DISABLED on every play-comm route when Learn & Play is off", async () => {
    const routes = Object.values(api.playComm).map((route) => ({
      method: route.method,
      path: route.path.replace(":id", "abc").replace(":childId", "1"),
    }));
    expect(routes).toHaveLength(11);
    await withApp(
      { id: 1, email: "a@b.c", name: "A", role: "caregiver" },
      async (request) => {
        for (const route of routes) {
          const res = await request(route.method, route.path, {});
          expect(res.status, `${route.method} ${route.path}`).toBe(404);
          expect(res.json).toMatchObject({ error: { code: "FEATURE_DISABLED" } });
        }
      },
      { enableLap: "0" },
    );
  });

  it("returns 401 without auth", async () => {
    await withApp(null, async (request) => {
      const res = await request("POST", api.playComm.draft.path, {
        childId: 1,
        sessionId: "s",
        deviceId: "d",
        segments: [childConfirmedSegment()],
      });
      expect(res.status).toBe(401);
    });
  });

  it("SEND_REQUIRES_CHILD_CONFIRMATION: 409 when no child-confirmed segment", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await withApp({ ...caregiver, role: "caregiver" }, async (request) => {
      const draft = await request("POST", api.playComm.draft.path, {
        id: "msg-1",
        childId: child.id,
        sessionId: "s",
        deviceId: "d",
        segments: [
          {
            id: "seg-p",
            modality: "typed",
            content: "partner",
            author: "partner",
            status: "confirmed",
            capturedAt: new Date().toISOString(),
          },
        ],
      });
      expect(draft.status).toBe(200);
      const sent = await request("POST", `/api/play-comm/messages/msg-1/send`, {});
      expect(sent.status).toBe(409);
      expect(sent.json).toMatchObject({ code: "SEND_REQUIRES_CHILD_CONFIRMATION" });
    });
  });

  it("sends when a child-authored confirmed segment exists", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await withApp({ ...caregiver, role: "caregiver" }, async (request) => {
      await request("POST", api.playComm.draft.path, {
        id: "msg-ok",
        childId: child.id,
        sessionId: "s",
        deviceId: "d",
        segments: [childConfirmedSegment()],
      });
      const sent = await request("POST", "/api/play-comm/messages/msg-ok/send", {});
      expect(sent.status).toBe(200);
      expect(sent.json).toMatchObject({ id: "msg-ok", status: "sent", childConfirmed: true });
    });
  });

  it("rejects extra send body keys", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await withApp({ ...caregiver, role: "caregiver" }, async (request) => {
      await request("POST", api.playComm.draft.path, {
        id: "msg-extra",
        childId: child.id,
        sessionId: "s",
        deviceId: "d",
        segments: [childConfirmedSegment()],
      });
      const sent = await request("POST", "/api/play-comm/messages/msg-extra/send", { unexpected: true });
      expect(sent.status).toBe(400);
    });
  });

  it("banned-field check wins over extra send keys", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await withApp({ ...caregiver, role: "caregiver" }, async (request) => {
      await request("POST", api.playComm.draft.path, {
        id: "msg-banned-send",
        childId: child.id,
        sessionId: "s",
        deviceId: "d",
        segments: [childConfirmedSegment()],
      });
      const sent = await request("POST", "/api/play-comm/messages/msg-banned-send/send", {
        unexpected: true,
        engagementScore: 1,
      });
      expect(sent.status).toBe(400);
      expect(sent.json).toMatchObject({ code: "SAFETY_POLICY_VIOLATION" });
    });
  });

  it("SUPPORT_ACTION_NOT_BEHAVIOR_SCORE: rejects banned scoring fields", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    const body = {
      eventType: "functional_support_requested",
      childId: String(child.id),
      sessionId: "s",
      responseId: "quiet",
      modality: "direct_touch",
      initiatedBy: "child",
      timestamp: new Date().toISOString(),
      engagementScore: 9,
    };
    expect(objectHasBannedPlayCommField(body)).not.toBeNull();
    await withApp({ ...caregiver, role: "caregiver" }, async (request) => {
      const res = await request("POST", api.playComm.functionalSupportEvent.path, body);
      expect(res.status).toBe(400);
    });
  });

  it("persists functional support without scoring FKs", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    const body = {
      eventType: "functional_support_requested",
      childId: String(child.id),
      sessionId: "s",
      responseId: "quiet",
      modality: "direct_touch",
      initiatedBy: "child",
      timestamp: new Date().toISOString(),
    };
    expect(objectHasBannedPlayCommField(body)).toBeNull();
    await withApp({ ...caregiver, role: "caregiver" }, async (request) => {
      const res = await request("POST", api.playComm.functionalSupportEvent.path, body);
      expect(res.status).toBe(201);
      expect(res.json).toMatchObject({ accepted: 1, eventType: "functional_support_requested" });
      const mem = storage as MemoryStorage;
      expect(mem.behaviorEvents).toHaveLength(0);
      expect(mem.functionalSupportEvents).toHaveLength(1);
    });
  });

  it("lists latest functional_support_events for Partner Mirror", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await withApp({ ...caregiver, role: "caregiver" }, async (request) => {
      await request("POST", api.playComm.functionalSupportEvent.path, {
        eventType: "functional_support_requested",
        childId: String(child.id),
        sessionId: "s",
        contextId: "transition",
        responseId: "quiet",
        modality: "direct_touch",
        initiatedBy: "child",
        timestamp: new Date().toISOString(),
      });
      const listed = await request(
        "GET",
        `${api.playComm.listFunctionalSupportEvents.path}?childId=${child.id}`,
      );
      expect(listed.status).toBe(200);
      const events = listed.json.events as Array<{ responseId: string; contextId: string | null }>;
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({ responseId: "quiet", contextId: "transition" });
    });
  });

  it("enqueues review triage after five matching support writes", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await withApp({ ...caregiver, role: "caregiver" }, async (request) => {
      for (let i = 0; i < 5; i++) {
        const res = await request("POST", api.playComm.functionalSupportEvent.path, {
          eventType: "functional_support_requested",
          childId: String(child.id),
          sessionId: "s",
          contextId: "transition",
          responseId: "quiet",
          modality: "direct_touch",
          initiatedBy: "child",
          timestamp: new Date().toISOString(),
        });
        expect(res.status).toBe(201);
      }
      const queue = await storage.listInstructionalReviewQueue(child.id, { status: "open" });
      const triage = queue.filter((row) => row.payload.source === "play_comm_triage");
      expect(triage).toHaveLength(1);
      expect(triage[0]?.payload.whatHappened).toMatch(/5 times in 7 days/);
      expect(JSON.stringify(triage[0]?.payload).toLowerCase()).not.toMatch(
        /anxious|meltdown|noncompliant|distress/,
      );
    });
  });

  it("returns help_me_say_more expansions (never named corrections)", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await withApp({ ...caregiver, role: "caregiver" }, async (request) => {
      const res = await request(
        "GET",
        `/api/play-comm/aac/expansions?childId=${child.id}&seg=dog`,
      );
      expect(res.status).toBe(200);
      expect(res.json.eventType).toBe(HELP_ME_SAY_MORE_EVENT_PREFIX);
      expect(JSON.stringify(res.json).toLowerCase()).not.toMatch(/correction|fixes|improvements/);
    });
  });

  it("ranks AAC shadow to at most 6 slots", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await withApp({ ...caregiver, role: "caregiver" }, async (request) => {
      const res = await request("GET", `/api/play-comm/aac/shadow?childId=${child.id}&context=support`);
      expect(res.status).toBe(200);
      const symbols = res.json.symbols as unknown[];
      expect(symbols.length).toBeLessThanOrEqual(6);
      expect(res.json.maxSlots).toBe(6);
    });
  });

  it("requires explicit context selection for support plans", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    const now = new Date().toISOString();
    await withApp({ ...caregiver, role: "caregiver" }, async (request) => {
      const missing = await request("POST", api.playComm.writeSupportPlan.path, {
        plan: {
          childId: child.id,
          context: "transition",
          label: "Transition",
          selectedBy: "caregiver",
          reviewedBy: [],
          reviewedAt: now,
          nextReviewAt: now,
          approvedResponses: fourResponses(),
        },
      });
      expect(missing.status).toBe(400);

      const implicit = await request("POST", api.playComm.writeSupportPlan.path, {
        selection: "device_inactivity",
        plan: {
          childId: child.id,
          context: "transition",
          label: "Transition",
          selectedBy: "caregiver",
          reviewedBy: [],
          reviewedAt: now,
          nextReviewAt: now,
          approvedResponses: fourResponses(),
        },
      });
      expect(implicit.status).toBe(400);

      const ok = await request("POST", api.playComm.writeSupportPlan.path, {
        selection: "explicit_partner_selection",
        plan: {
          childId: child.id,
          context: "transition",
          label: "Transition",
          selectedBy: "caregiver",
          reviewedBy: [],
          reviewedAt: now,
          nextReviewAt: now,
          approvedResponses: fourResponses(),
        },
      });
      expect(ok.status).toBe(201);
      expect(ok.json).toMatchObject({ reviewQueued: true });
    });
  });

  it("blocks therapists from compose writes and allows partner-response", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    const mem = storage as MemoryStorage;
    const therapist = await mem.createUser({
      email: `t-${Date.now()}@example.com`,
      passwordHash: "x",
      name: "Therapist",
      role: "therapist",
    } as Parameters<MemoryStorage["createUser"]>[0]);
    await mem.createTherapistChildLink({
      therapistId: therapist.id,
      childId: child.id,
      caregiverId: caregiver.id,
      inviteId: 1,
    });

    await withApp({ ...therapist, role: "therapist" }, async (request) => {
      const draft = await request("POST", api.playComm.draft.path, {
        childId: child.id,
        sessionId: "s",
        deviceId: "d",
        segments: [childConfirmedSegment()],
      });
      expect(draft.status).toBe(403);
    });

    let eventId = "";
    await withApp({ ...caregiver, role: "caregiver" }, async (request) => {
      const created = await request("POST", api.playComm.functionalSupportEvent.path, {
        eventType: "functional_support_requested",
        childId: String(child.id),
        sessionId: "s",
        responseId: "help",
        modality: "direct_touch",
        initiatedBy: "child",
        timestamp: new Date().toISOString(),
      });
      expect(created.status).toBe(201);
      eventId = String(created.json.id);
    });

    await withApp({ ...therapist, role: "therapist" }, async (request) => {
      const partner = await request("POST", api.playComm.partnerResponseEvent.path, {
        eventType: "partner_response_recorded",
        functionalSupportEventId: eventId,
        actionId: "give_space",
        recordedBy: "clinician",
        timestamp: new Date().toISOString(),
      });
      expect(partner.status).toBe(201);
    });
  });

  it("SEND_REQUIRES_CHILD_CONFIRMATION: system_suggestion-only messages cannot be sent", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await withApp({ ...caregiver, role: "caregiver" }, async (request) => {
      await request("POST", api.playComm.draft.path, {
        id: "msg-suggestion-only",
        childId: child.id,
        sessionId: "s",
        deviceId: "d",
        segments: [
          {
            id: "help_me_say_more:phrase:0:abc",
            modality: "precomposed_phrase",
            content: "I want to show you my dog",
            author: "system_suggestion",
            status: "confirmed",
            capturedAt: new Date().toISOString(),
          },
        ],
      });
      const sent = await request("POST", "/api/play-comm/messages/msg-suggestion-only/send", {});
      expect(sent.status).toBe(409);
      expect(sent.json).toMatchObject({ code: "SEND_REQUIRES_CHILD_CONFIRMATION" });
    });
  });

  it("appends a repair event with the expected payload shape", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    const body = {
      eventType: "repair_action_used",
      actionId: "not_that",
      childId: String(child.id),
      sessionId: "s",
      priorMessageId: "msg-1",
      timestamp: new Date().toISOString(),
    };
    expect(objectHasBannedPlayCommField(body)).toBeNull();
    await withApp({ ...caregiver, role: "caregiver" }, async (request) => {
      const res = await request("POST", api.playComm.repairEvent.path, body);
      expect(res.status).toBe(201);
      expect(res.json).toMatchObject({ accepted: 1, eventType: "repair_action_used" });
      const mem = storage as MemoryStorage;
      expect(mem.repairEvents).toHaveLength(1);
      expect(mem.repairEvents[0]).toMatchObject({
        actionId: "not_that",
        childId: child.id,
        sessionId: "s",
        priorMessageId: "msg-1",
      });
      expect(objectHasBannedPlayCommField(mem.repairEvents[0])).toBeNull();
      expect(mem.behaviorEvents).toHaveLength(0);
    });
  });

  it("rejects unknown repair action ids", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    await withApp({ ...caregiver, role: "caregiver" }, async (request) => {
      const res = await request("POST", api.playComm.repairEvent.path, {
        eventType: "repair_action_used",
        actionId: "make_it_better",
        childId: String(child.id),
        sessionId: "s",
        timestamp: new Date().toISOString(),
      });
      expect(res.status).toBe(400);
    });
  });

  it("a client cannot self-establish a plan by sending reviewedBy", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    const now = new Date().toISOString();
    await withApp({ ...caregiver, role: "caregiver" }, async (request) => {
      const res = await request("POST", api.playComm.writeSupportPlan.path, {
        selection: "explicit_partner_selection",
        plan: {
          id: "plan-self",
          childId: child.id,
          context: "transition",
          label: "Transition",
          selectedBy: "caregiver",
          reviewedBy: ["i-approved-myself"],
          reviewedAt: now,
          nextReviewAt: now,
          approvedResponses: fourResponses(),
        },
      });
      expect(res.status).toBe(201);
      expect(res.json).toMatchObject({ reviewQueued: true });
      expect((res.json.plan as { established: boolean }).established).toBe(false);
      expect((res.json.plan as { reviewedBy: string[] }).reviewedBy).toEqual([]);
    });
  });

  it("a plan becomes established only through review queue approval", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    const now = new Date().toISOString();
    await withApp(
      { ...caregiver, role: "caregiver" },
      async (request) => {
        const written = await request("POST", api.playComm.writeSupportPlan.path, {
          selection: "explicit_partner_selection",
          plan: {
            id: "plan-review",
            childId: child.id,
            context: "transition",
            label: "Transition",
            selectedBy: "caregiver",
            reviewedBy: [],
            reviewedAt: now,
            nextReviewAt: now,
            approvedResponses: fourResponses(),
          },
        });
        expect((written.json.plan as { established: boolean }).established).toBe(false);

        const queue = await storage.listInstructionalReviewQueue(child.id);
        const item = queue.find((row) => row.kind === "functional_support_plan");
        expect(item).toBeDefined();

        const decided = await request(
          "POST",
          `/api/instructional/review-queue/${item!.id}/decide`,
          { status: "approved" },
        );
        expect(decided.status).toBe(200);

        const listed = await request("GET", `/api/play-comm/support-plans/${child.id}`);
        const plans = listed.json.plans as Array<{ id: string; established: boolean }>;
        expect(plans.find((p) => p.id === "plan-review")?.established).toBe(true);
      },
      { withInstructionalRoutes: true },
    );
  });

  it("every play-comm handler is behind requireAuth and child-access checks", () => {
    const src = readFileSync(join(process.cwd(), "server/routes/registerPlayCommRoutes.ts"), "utf8");
    const handlers = src.split(/\n  app\.(get|post|delete|put|patch)\(/).slice(1);
    const bodies = handlers.filter((_, i) => i % 2 === 1);
    expect(bodies.length).toBe(11);
    for (const body of bodies) {
      expect(body).toMatch(/requireAuth\(req, res\)/);
    }
    const accessGuarded = bodies.filter((body) => /assertPlayCommChildAccess/.test(body));
    expect(accessGuarded.length).toBe(11);
    expect(src).toMatch(/assertOwnsChild\(req\.sessionUser!\.id, childProfile\.userId, res\)/);
  });

  it("per-child playtimeEnabled=false → 403 PLAYTIME_DISABLED even with global flag on", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    const mem = storage as MemoryStorage;
    await mem.updateChildProfile(child.id, { playtimeEnabled: false });
    await withApp({ ...caregiver, role: "caregiver" }, async (request) => {
      const draft = await request("POST", api.playComm.draft.path, {
        childId: child.id,
        sessionId: "s",
        deviceId: "d",
        segments: [childConfirmedSegment()],
      });
      expect(draft.status).toBe(403);
      expect(draft.json).toMatchObject({ error: { code: "PLAYTIME_DISABLED" } });
    });
  });

  it("draft rejects a segment whose modality the caregiver has disabled for Playtime", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    const mem = storage as MemoryStorage;
    await mem.upsertPlaytimeSettings(child.id, {
      ...DEFAULT_PLAYTIME_SETTINGS,
      allowedCommunicationModalities: ["aac_symbol", "spoken"],
    });
    await withApp({ ...caregiver, role: "caregiver" }, async (request) => {
      const draft = await request("POST", api.playComm.draft.path, {
        childId: child.id,
        sessionId: "s",
        deviceId: "d",
        segments: [childConfirmedSegment()], // modality: "typed" — not in the allowed list
      });
      expect(draft.status).toBe(400);
    });
  });

  it("AAC (aac_symbol) always drafts, even if the caregiver's allowlist would otherwise omit it", async () => {
    const { caregiver, child } = await seedCaregiverChild();
    const mem = storage as MemoryStorage;
    await mem.upsertPlaytimeSettings(child.id, {
      ...DEFAULT_PLAYTIME_SETTINGS,
      allowedCommunicationModalities: ["spoken"], // aac_symbol re-added by normalizePlaytimeSettings anyway
    });
    await withApp({ ...caregiver, role: "caregiver" }, async (request) => {
      const draft = await request("POST", api.playComm.draft.path, {
        childId: child.id,
        sessionId: "s",
        deviceId: "d",
        segments: [
          {
            id: "seg-aac",
            modality: "aac_symbol",
            symbolIds: ["sym-1"],
            author: "child",
            status: "confirmed",
            capturedAt: new Date().toISOString(),
          },
        ],
      });
      expect(draft.status).toBe(201);
    });
  });

  it("never calls createBehaviorEvent or reads behavior_events", () => {
    const src = readFileSync(join(process.cwd(), "server/routes/registerPlayCommRoutes.ts"), "utf8");
    const dbSrc = readFileSync(join(process.cwd(), "server/storage/db/playComm.ts"), "utf8");
    const memSrc = readFileSync(join(process.cwd(), "server/storage/memory/playComm.ts"), "utf8");
    for (const text of [src, dbSrc, memSrc]) {
      expect(text).not.toMatch(/createBehaviorEvent/);
      expect(text).not.toMatch(/behavior_events/);
      expect(text).not.toMatch(/SENSORY_OVERLOAD_DETECTED/);
    }
  });
});
