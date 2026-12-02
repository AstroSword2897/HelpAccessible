/** @vitest-environment node */
/** Plan 5.F F-3: caregiver marks on passages; owner only, once per week, 30 a day, synthetic not recorded. */
import express from "express";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { server as mswServer } from "../../test/setup";
import { MemoryStorage } from "../storage/MemoryStorage";
import { registerEvidenceFeedbackRoutes } from "./registerEvidenceFeedbackRoutes";
import { listenOnLoopback } from "../../test/listenOnLoopback";

beforeAll(() => mswServer.close());
afterAll(() => mswServer.listen({ onUnhandledRequest: "error" }));

type User = { id: number; email: string; role: string };
const newUser = (s: MemoryStorage, email: string, role = "caregiver") =>
  s.createUser({ email, passwordHash: "x", name: "U", role } as Parameters<MemoryStorage["createUser"]>[0]) as Promise<User>;
const newChild = (s: MemoryStorage, userId: number) =>
  s.createChildProfile({ userId, name: "K", avatar: "a", theme: "calm", complexityLevel: 1, interfaceType: "hybrid" });

async function withApp(
  s: MemoryStorage,
  run: (post: (user: User, body: unknown) => Promise<number>) => Promise<void>,
  ragEnabled = true,
) {
  let current: User | undefined;
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as express.Request & { sessionUser?: User }).sessionUser = current;
    next();
  });
  registerEvidenceFeedbackRoutes(app, s, () => ragEnabled);
  const srv = await listenOnLoopback(app);
  const { port } = srv.address() as AddressInfo;
  try {
    await run(async (user, body) => {
      current = user;
      const res = await fetch(`http://127.0.0.1:${port}/api/behavior/evidence-feedback`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      return res.status;
    });
  } finally {
    srv.close();
  }
}

const mark = (childId: number, n = 1, helpful = true) => ({ childId, evidenceId: `syn-ok:a:${n}`, interventionId: "PRE_TRANSITION_VISUAL_SCHEDULE", helpful });

describe("POST /api/behavior/evidence-feedback (5.F F-3)", () => {
  it("is closed while ragEvidence is off: 404 FEATURE_DISABLED and nothing recorded (RAG-F1)", async () => {
    const s = new MemoryStorage();
    const owner = await newUser(s, "o@example.invalid");
    const child = await newChild(s, owner.id);
    await withApp(s, async (post) => expect(await post(owner, mark(child.id))).toBe(404), false);
    expect(await s.listEvidenceMarksSince("2000-01-01")).toEqual([]);
  });

  it("with the default flag reader and no RAG_EVIDENCE set, the endpoint is closed", async () => {
    const s = new MemoryStorage();
    const owner = await newUser(s, "o@example.invalid");
    const child = await newChild(s, owner.id);
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      (req as express.Request & { sessionUser?: User }).sessionUser = owner;
      next();
    });
    registerEvidenceFeedbackRoutes(app, s);
    const srv = await listenOnLoopback(app);
    try {
      const { port } = srv.address() as AddressInfo;
      const res = await fetch(`http://127.0.0.1:${port}/api/behavior/evidence-feedback`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(mark(child.id)),
      });
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: { code: "FEATURE_DISABLED", message: "Source evidence is not enabled" } });
    } finally {
      srv.close();
    }
    expect(await s.listEvidenceMarksSince("2000-01-01")).toEqual([]);
  });
  it("records the owner's mark; a second mark that week replaces it", async () => {
    const s = new MemoryStorage();
    const owner = await newUser(s, "o@example.invalid");
    const child = await newChild(s, owner.id);
    await withApp(s, async (post) => {
      expect(await post(owner, mark(child.id))).toBe(201);
      expect(await post(owner, mark(child.id, 1, false))).toBe(201);
    });
    expect(await s.listEvidenceMarksSince("2000-01-01")).toEqual([expect.objectContaining({ householdId: owner.id, helpful: false })]);
  });

  it("refuses another family and a therapist, recording nothing", async () => {
    const s = new MemoryStorage();
    const owner = await newUser(s, "o@example.invalid");
    const other = await newUser(s, "x@example.invalid");
    const therapist = await newUser(s, "t@example.invalid", "therapist");
    const child = await newChild(s, owner.id);
    await withApp(s, async (post) => {
      expect(await post(other, mark(child.id))).toBe(403);
      expect(await post(therapist, mark(child.id))).toBe(403);
    });
    expect(await s.listEvidenceMarksSince("2000-01-01")).toEqual([]);
  });

  it.each([{ note: "free text" }, { evidenceId: "DROP TABLE" }, { interventionId: "MADE_UP" }])("refuses a malformed body: %o", async (over) => {
    const s = new MemoryStorage();
    const owner = await newUser(s, "o@example.invalid");
    const child = await newChild(s, owner.id);
    await withApp(s, async (post) => expect(await post(owner, { ...mark(child.id), ...over })).toBe(400));
  });

  it("accepts a synthetic household's mark without recording it", async () => {
    const s = new MemoryStorage();
    const syn = await newUser(s, "run@synthetic.auxel.test");
    const child = await newChild(s, syn.id);
    await withApp(s, async (post) => expect(await post(syn, mark(child.id))).toBe(202));
    expect(await s.listEvidenceMarksSince("2000-01-01")).toEqual([]);
  });

  it("stops at 30 marks a day per household", async () => {
    const s = new MemoryStorage();
    const owner = await newUser(s, "o@example.invalid");
    const child = await newChild(s, owner.id);
    await withApp(s, async (post) => {
      for (let n = 1; n <= 30; n++) expect(await post(owner, mark(child.id, n))).toBe(201);
      expect(await post(owner, mark(child.id, 31))).toBe(429);
    });
  });

  it("marks are deleted with the account", async () => {
    const s = new MemoryStorage();
    const owner = await newUser(s, "o@example.invalid");
    const child = await newChild(s, owner.id);
    await withApp(s, async (post) => expect(await post(owner, mark(child.id))).toBe(201));
    await s.deleteAccountData(owner.id, []);
    expect(await s.listEvidenceMarksSince("2000-01-01")).toEqual([]);
  });
});
