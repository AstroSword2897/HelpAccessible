/** @vitest-environment node */
/**
 * Shared harness for behaviour route tests (C-1): one in-process app per test on private loopback, plus
 * fixtures that look like real accounts. A family has every record the behaviour routes return; a
 * therapist has no child of their own; a link is a real active therapist link.
 */
import express from "express";
import http from "node:http";
import type { Server } from "node:http";
import { GOAL_TEXT_VERSION } from "@shared/behavior/carePlanPatch";
import { storage, type MemoryStorage } from "../storage";
import { registerBehaviorRoutes, type BehaviorRouteDeps } from "./registerBehaviorRoutes";

export type SessionUser = { id: number; email: string; name: string; role: "caregiver" | "therapist" };
export type JsonResponse = { status: number; json: unknown };
export type Request = (method: string, path: string, body?: unknown) => Promise<JsonResponse>;

export async function withBehaviorApp(
  sessionUser: SessionUser,
  run: (request: Request) => Promise<void>,
  deps?: BehaviorRouteDeps,
): Promise<void> {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as express.Request & { sessionUser: SessionUser }).sessionUser = sessionUser;
    next();
  });
  registerBehaviorRoutes(app, deps);
  const server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const { port } = server.address() as { port: number };

  const request: Request = (method, path, body) =>
    new Promise((resolve, reject) => {
      const payload = body === undefined ? undefined : JSON.stringify(body);
      const req = http.request(
        {
          hostname: "127.0.0.1",
          port,
          path,
          method,
          headers: payload ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) } : undefined,
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on("data", (c) => chunks.push(c));
          res.on("end", () => {
            const text = Buffer.concat(chunks).toString("utf8");
            let json: unknown;
            try {
              json = text ? JSON.parse(text) : undefined;
            } catch {
              json = { raw: text.slice(0, 200) };
            }
            resolve({ status: res.statusCode ?? 0, json });
          });
        },
      );
      req.on("error", reject);
      req.end(payload);
    });

  try {
    await run(request);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
}

const mem = () => storage as MemoryStorage;
const DAY = 24 * 60 * 60 * 1000;
let seq = 0;

async function user(label: string, role: SessionUser["role"]): Promise<SessionUser> {
  seq += 1;
  const u = await mem().createUser({ email: `${label}-${seq}@example.test`, passwordHash: "x", name: label, role } as never);
  return { id: u.id, email: u.email, name: u.name, role };
}

/** A caregiver and one child with an ABC event, a care-plan item, a completion and an outcome snapshot. */
export async function seedFamily(label: string): Promise<{ caregiver: SessionUser; childId: number }> {
  const caregiver = await user(label, "caregiver");
  const child = await mem().createChildProfile({
    userId: caregiver.id,
    name: `${label}-kid`,
    avatar: "a.png",
    theme: "calm",
    complexityLevel: 1,
    interfaceType: "hybrid",
  });
  const now = Date.now();
  await mem().createBehaviorEvent({
    childId: child.id,
    antecedent: `${label} antecedent`,
    behavior: "hitting",
    consequence: "removed",
    severity: "high",
    contextTags: [],
    notes: `${label} note`,
    occurredAt: new Date(now - 2 * DAY),
  });
  const [item] = await mem().appendCarePlanItems(child.id, [
    {
      goalText: `${label} goal`,
      interventionId: "ENABLE_REGULATION_MODE",
      sourcePatternId: "SEVERITY_RISING",
      sourceRuleId: "SEVERITY_RISING→ENABLE_REGULATION_MODE",
      reviewDate: new Date(now + 7 * DAY),
      status: "active",
      source: "rule_engine",
      goalTextVersion: GOAL_TEXT_VERSION,
    },
  ]);
  await mem().recordInterventionCompletion(child.id, {
    interventionId: "ENABLE_REGULATION_MODE",
    completedAt: new Date(now - DAY),
    source: "manual",
    carePlanItemId: item.id,
    notes: null,
  });
  await mem().insertOutcomeSnapshot(child.id, {
    windowDays: 28,
    patternIds: ["SEVERITY_RISING"],
    severityCounts: { low: 0, medium: 0, high: 1 },
    abcEventCount: 1,
    recommendationIds: ["ENABLE_REGULATION_MODE"],
  } as never);
  return { caregiver, childId: child.id };
}

/** A therapist account with no child of its own. */
export function seedTherapist(label: string): Promise<SessionUser> {
  return user(label, "therapist");
}

/** An active link giving the therapist read access to the child, as an accepted invite creates it. */
export async function linkTherapist(therapist: SessionUser, family: { caregiver: SessionUser; childId: number }): Promise<void> {
  await mem().createTherapistChildLink({
    therapistId: therapist.id,
    childId: family.childId,
    caregiverId: family.caregiver.id,
    inviteId: 1,
  });
}

/** Every `childId` found anywhere in a JSON value: what a response actually says about whose data it holds. */
export function childIdsIn(value: unknown): Set<number> {
  const found = new Set<number>();
  const visit = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(visit);
    else if (v && typeof v === "object") {
      for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
        if ((k === "childId" || k === "child_id") && typeof x === "number") found.add(x);
        visit(x);
      }
    }
  };
  visit(value);
  return found;
}
