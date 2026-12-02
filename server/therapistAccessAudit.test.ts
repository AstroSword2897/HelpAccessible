/** @vitest-environment node */
// SEC-05: every therapist read of child data is audited, on every route, and a failed audit write is surfaced.
import express from "express";
import http from "node:http";
import type { Server } from "node:http";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { server as mswServer } from "../test/setup";
import { MemoryStorage } from "./storage";
import { registerPhase4Routes } from "./registerPhase4Routes";
import { logger } from "./log";

async function getAs(storage: MemoryStorage, user: Record<string, unknown>, path: string): Promise<number> {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as express.Request & { sessionUser: unknown }).sessionUser = user;
    next();
  });
  registerPhase4Routes(app, storage);
  const srv = await new Promise<Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const { port } = srv.address() as { port: number };
  const status = await new Promise<number>((resolve, reject) => {
    const req = http.request({ hostname: "127.0.0.1", port, path, method: "GET" }, (res) => {
      res.resume();
      res.on("end", () => resolve(res.statusCode ?? 0));
    });
    req.on("error", reject);
    req.end();
  });
  await new Promise<void>((resolve) => srv.close(() => resolve()));
  return status;
}

async function seed(storage: MemoryStorage, linked: boolean) {
  const caregiver = await storage.createUser({ email: "cg@example.com", passwordHash: "x", name: "CG", role: "caregiver" } as Parameters<MemoryStorage["createUser"]>[0]);
  const child = await storage.createChildProfile({ userId: caregiver.id, name: "Kid", avatar: "a.png", theme: "calm", complexityLevel: 1, interfaceType: "hybrid" } as Parameters<MemoryStorage["createChildProfile"]>[0]);
  const therapist = await storage.createUser({ email: "bcba@example.com", passwordHash: "x", name: "BCBA", role: "therapist" } as Parameters<MemoryStorage["createUser"]>[0]);
  if (linked) {
    await storage.createTherapistChildLink({ therapistId: therapist.id, childId: child.id, caregiverId: caregiver.id, inviteId: 1 });
  }
  return { child, therapist: { ...therapist, role: "therapist" } };
}

beforeAll(() => mswServer.close());
afterAll(() => mswServer.listen({ onUnhandledRequest: "error" }));
afterEach(() => vi.restoreAllMocks());

describe("therapist access audit (SEC-05)", () => {
  it.each(["summary", "export"])("a granted read of /%s writes an audit row for that route", async (route) => {
    const storage = new MemoryStorage();
    const { child, therapist } = await seed(storage, true);
    const log = vi.spyOn(storage, "logTherapistAccess");

    const status = await getAs(storage, therapist, `/api/therapist/children/${child.id}/${route}`);

    expect(status).toBe(200);
    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith(
      expect.objectContaining({ therapistId: therapist.id, childId: child.id, method: "GET", route: expect.stringContaining(route) }),
    );
  });

  it("a refused read (no link) writes no audit row", async () => {
    const storage = new MemoryStorage();
    const { child, therapist } = await seed(storage, false);
    const log = vi.spyOn(storage, "logTherapistAccess");

    const status = await getAs(storage, therapist, `/api/therapist/children/${child.id}/summary`);

    expect(status).toBe(403);
    expect(log).not.toHaveBeenCalled();
  });

  it("a failed audit write is reported as an error instead of being swallowed", async () => {
    const storage = new MemoryStorage();
    const { child, therapist } = await seed(storage, true);
    vi.spyOn(storage, "logTherapistAccess").mockRejectedValue(new Error("audit table down"));
    const errorLog = vi.spyOn(logger, "error");

    const status = await getAs(storage, therapist, `/api/therapist/children/${child.id}/summary`);

    expect(status).toBe(200);
    expect(errorLog).toHaveBeenCalledWith(
      expect.objectContaining({ event_type: "therapist_access_audit_failed", childId: child.id }),
      expect.any(String),
    );
  });
});
