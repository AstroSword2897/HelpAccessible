/** @vitest-environment node */
/**
 * AUTHZ-1 §3.1: an identifier that points at another family's record is refused with no data and no side
 * effect: crisis events, review-queue items, therapist invites, pronunciation overrides and therapist child
 * routes. Each case also has a control: the owner (or a linked therapist, where allowed) succeeds.
 */
import { randomUUID } from "node:crypto";
import http from "node:http";
import type { Server } from "node:http";
import express from "express";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { server as mswServer } from "../../test/setup";
import { resetStorageForTests, storage } from "../storage";
import { registerPhase4Routes } from "../registerPhase4Routes";
import { registerInstructionalSafetyRoutes } from "./registerInstructionalSafetyRoutes";
import { registerAdaptiveRoutes } from "./registerAdaptiveRoutes";

type Role = "caregiver" | "therapist";
type SessionUser = { id: number; email: string; name: string; role: Role };
type Answer = { status: number; json: Record<string, unknown> };

async function user(role: Role): Promise<SessionUser> {
  const u = await storage.createUser({ email: `${role}-${randomUUID()}@example.com`, passwordHash: "h", name: role, role });
  return { id: u.id, email: u.email, name: u.name, role };
}

async function family() {
  const caregiver = await user("caregiver");
  const child = await storage.createChildProfile({
    userId: caregiver.id,
    name: `child-${randomUUID()}`,
    avatar: "a.png",
    theme: "calm",
    complexityLevel: 1,
    interfaceType: "hybrid",
  });
  return { caregiver, childId: child.id };
}

function parseBody(text: string): Record<string, unknown> {
  if (!text) return {};
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return { raw: text.slice(0, 80) }; // a non-JSON body is kept short for the assertion message
  }
}

async function call(session: SessionUser, method: string, path: string, body?: unknown): Promise<Answer> {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as express.Request & { sessionUser: SessionUser }).sessionUser = session;
    next();
  });
  registerPhase4Routes(app, storage);
  registerInstructionalSafetyRoutes(app);
  registerAdaptiveRoutes(app);
  const server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const { port } = server.address() as { port: number };
  const payload = body === undefined ? undefined : JSON.stringify(body);
  try {
    return await new Promise<Answer>((resolve, reject) => {
      const req = http.request(
        { hostname: "127.0.0.1", port, path, method,
          headers: payload ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) } : {} },
        (res) => {
          let text = "";
          res.on("data", (c) => (text += c));
          res.on("end", () => resolve({ status: res.statusCode ?? 0, json: parseBody(text) }));
        },
      );
      req.on("error", reject);
      req.end(payload);
    });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

const refused = (a: Answer) => a.status === 403 || a.status === 404;

describe("indirect identifiers never reach another family's records (AUTHZ-1 §3.1)", () => {
  beforeAll(() => mswServer.close());
  afterAll(() => mswServer.listen({ onUnhandledRequest: "error" }));
  beforeEach(() => resetStorageForTests());

  it("crisis events: another family's event cannot be acknowledged, escalated, resolved or viewed", async () => {
    const a = await family();
    const b = await family();
    const event = await storage.insertCrisisEvent({
      childId: b.childId,
      triggerType: "child_safety_signal",
      severity: "critical",
      triggerPayload: {},
    } as Parameters<typeof storage.insertCrisisEvent>[0]);

    // Valid bodies, so the request reaches the authorization check rather than stopping at validation.
    const bodies: Record<string, unknown> = { acknowledge: {}, escalate: { handoffTo: "Clinic" }, resolve: {}, viewed: {} };
    for (const action of ["acknowledge", "escalate", "resolve", "viewed"]) {
      const res = await call(a.caregiver, "POST", `/api/crisis/events/${event.id}/${action}`, bodies[action]);
      expect(refused(res), `${action}: ${res.status}`).toBe(true);
    }
    expect((await storage.getCrisisEvent(event.id))?.status).toBe(event.status);

    const owner = await call(b.caregiver, "POST", `/api/crisis/events/${event.id}/acknowledge`, {});
    expect(owner.status).toBe(200);
  });

  it("crisis events: only the caregiver changes an alert; a linked therapist may only mark it seen (F-2, docs/crisis/CRISIS_BANNER_V1.md)", async () => {
    const b = await family();
    const event = await storage.insertCrisisEvent({
      childId: b.childId,
      triggerType: "child_safety_signal",
      severity: "critical",
      triggerPayload: {},
    } as Parameters<typeof storage.insertCrisisEvent>[0]);
    const unlinked = await user("therapist");
    const linked = await user("therapist");
    await storage.createTherapistChildLink({ therapistId: linked.id, childId: b.childId, caregiverId: b.caregiver.id, inviteId: 1 });
    const CAREGIVER_ONLY = "Only the child's caregiver can acknowledge, escalate or resolve an alert.";

    // Every therapist, linked or not, is refused by the caregiver-only gate, and the event is unchanged.
    for (const therapist of [unlinked, linked]) {
      // Valid bodies, so the refusal comes from the role gate and not from body validation.
      const bodies: Record<string, unknown> = { acknowledge: {}, escalate: { handoffTo: "emergency services" }, resolve: {} };
      for (const action of ["acknowledge", "escalate", "resolve"]) {
        const res = await call(therapist, "POST", `/api/crisis/events/${event.id}/${action}`, bodies[action]);
        expect(res.status, `${action}`).toBe(403);
        expect((res.json.error as { message?: string })?.message, action).toBe(CAREGIVER_ONLY);
      }
    }
    expect((await storage.getCrisisEvent(event.id))?.status).toBe(event.status);

    // Marking it seen: the unlinked therapist is refused by the link check; the linked one is allowed.
    const unlinkedView = await call(unlinked, "POST", `/api/crisis/events/${event.id}/viewed`, {});
    expect(refused(unlinkedView), String(unlinkedView.status)).toBe(true);
    expect((unlinkedView.json.error as { message?: string })?.message).not.toBe(CAREGIVER_ONLY);
    expect((await call(linked, "POST", `/api/crisis/events/${event.id}/viewed`, {})).status).toBe(200);

    // The caregiver is the one who acknowledges: the answer names the change and storage holds it.
    const ack = await call(b.caregiver, "POST", `/api/crisis/events/${event.id}/acknowledge`, {});
    expect(ack.status).toBe(200);
    expect(ack.json).toMatchObject({ eventId: event.id, previousStatus: event.status, newStatus: "acknowledged", transitionedBy: b.caregiver.id });
    expect((await storage.getCrisisEvent(event.id))?.status).toBe("acknowledged");
  });

  it("review queue: another family's item cannot be decided", async () => {
    const a = await family();
    const b = await family();
    const item = await storage.insertInstructionalReviewQueueItem({ childId: b.childId, kind: "goal_change", payload: {} });

    const res = await call(a.caregiver, "POST", `/api/instructional/review-queue/${item.id}/decide`, { status: "approved" });

    expect(refused(res), String(res.status)).toBe(true);
    expect((await storage.getInstructionalReviewQueueItem(item.id))?.status).toBe(item.status);
  });

  it("therapist invites: another caregiver's invite cannot be revoked", async () => {
    const a = await family();
    const b = await family();
    const invite = await storage.createTherapistInvite({
      token: randomUUID().repeat(2),
      tokenHash: randomUUID(),
      caregiverId: b.caregiver.id,
      childId: b.childId,
      inviteeEmail: "therapist@example.com",
      expiresAt: new Date(Date.now() + 86_400_000),
    });

    const res = await call(a.caregiver, "DELETE", `/api/therapist/invites/${invite.id}`);

    expect(refused(res), String(res.status)).toBe(true);
    expect((await storage.getTherapistInviteById(invite.id))?.status).toBe(invite.status);
  });

  it("pronunciation overrides: another child's override cannot be deleted, by its id or by naming that child", async () => {
    const a = await family();
    const b = await family();
    const override = await storage.upsertPronunciationOverride({
      childId: b.childId,
      term: "Zephyrine",
      spoken: "zef-ih-reen",
      category: "name",
      verified: true,
      source: "caregiver",
    });

    const byOwnChild = await call(a.caregiver, "DELETE", `/api/voice/pronunciation-overrides/${override.id}?childId=${a.childId}`);
    const byOtherChild = await call(a.caregiver, "DELETE", `/api/voice/pronunciation-overrides/${override.id}?childId=${b.childId}`);

    expect(refused(byOwnChild), String(byOwnChild.status)).toBe(true);
    expect(refused(byOtherChild), String(byOtherChild.status)).toBe(true);
    expect((await storage.listPronunciationOverrides(b.childId)).map((o) => o.id)).toContain(override.id);
  });

  it("therapist child routes: an unlinked therapist gets nothing for a child id", async () => {
    const b = await family();
    const unlinked = await user("therapist");

    for (const route of ["summary", "trends", "sessions", "adherence", "export"]) {
      const res = await call(unlinked, "GET", `/api/therapist/children/${b.childId}/${route}`);
      expect(refused(res), `${route}: ${res.status}`).toBe(true);
    }
  });

  it("deletion race: a deleted family's crisis event id answers 404", async () => {
    const a = await family();
    const b = await family();
    const event = await storage.insertCrisisEvent({
      childId: b.childId,
      triggerType: "child_safety_signal",
      severity: "critical",
      triggerPayload: {},
    } as Parameters<typeof storage.insertCrisisEvent>[0]);
    await storage.deleteAccountData(b.caregiver.id, []);

    expect((await call(a.caregiver, "POST", `/api/crisis/events/${event.id}/acknowledge`, {})).status).toBe(404);
  });
});
