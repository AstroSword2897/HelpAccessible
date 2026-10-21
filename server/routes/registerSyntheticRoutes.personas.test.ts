/** @vitest-environment node */
/**
 * SYN-2 (plan 1.3a, 1.3d): the therapist persona is linked read-only to a pool caregiver's child; a disposable account
 * is made per run; the sweep deletes only disposable accounts no journey holds and old per-run signup accounts, through
 * the real account deletion. Every route stays behind SYNTHETICS_ENABLED and the shared secret.
 */
import type { Server } from "node:http";
import express from "express";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { server as mswServer } from "../../test/setup";
import { resetStorageForTests, storage } from "../storage";
import { registerSyntheticRoutes } from "./registerSyntheticRoutes";
import { syntheticEmail, syntheticSignupEmail } from "@shared/synthetics/email";
import { assertScenarioActionsAllowed, syntheticScenarioSchema } from "@shared/synthetics/scenario";

const SECRET = "a-synthetics-secret-for-tests";
const PASSWORD = "Synthetic-password-1!";
let server: Server;
let base: string;

async function post(path: string, body: unknown, secret: string | null = SECRET): Promise<{ status: number; json: Record<string, unknown> }> {
  const res = await fetch(`${base}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(secret ? { "X-Synthetic-Secret": secret } : {}) },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, json: text ? (JSON.parse(text) as Record<string, unknown>) : {} };
}

beforeAll(async () => {
  mswServer.close();
  const app = express();
  app.use(express.json());
  registerSyntheticRoutes(app);
  server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
afterAll(async () => {
  await new Promise((r) => server.close(r));
  mswServer.listen({ onUnhandledRequest: "error" });
});
beforeEach(() => {
  resetStorageForTests();
  vi.stubEnv("SYNTHETICS_ENABLED", "1");
  vi.stubEnv("SYNTHETICS_SHARED_SECRET", SECRET);
  vi.stubEnv("SYNTHETICS_CAREGIVER_PIN", "4821");
  vi.stubEnv("VOICE_TTS_SERVICE_URL", "");
});
afterEach(() => vi.unstubAllEnvs());

describe("synthetic routes stay closed (SYN-2)", () => {
  it.each(["/internal/synthetics/provision", "/internal/synthetics/sweep"])("%s: 404 when synthetics are off, 401 without the secret", async (path) => {
    expect((await post(path, { password: PASSWORD, disposable: true }, null)).status).toBe(401);
    expect((await post(path, { password: PASSWORD, disposable: true }, "wrong-secret")).status).toBe(401);
    vi.stubEnv("SYNTHETICS_ENABLED", "0");
    expect((await post(path, { password: PASSWORD, disposable: true })).status).toBe(404);
  });

  it("refuses unknown provision fields", async () => {
    expect((await post("/internal/synthetics/provision", { password: PASSWORD, userId: 1 })).status).toBe(400);
  });
});

describe("therapist persona (1.3a)", () => {
  it("is a therapist linked read-only to SU-002's child, once, however often the pool is provisioned", async () => {
    const first = await post("/internal/synthetics/provision", { password: PASSWORD });
    expect(first.status).toBe(200);
    expect(first.json.therapistLinkCreated).toBe(true);
    expect((await post("/internal/synthetics/provision", { password: PASSWORD })).json.therapistLinkCreated).toBe(false);

    const therapist = await storage.getUserByEmail(syntheticEmail("SU-013"));
    const caregiver = await storage.getUserByEmail(syntheticEmail("SU-002"));
    expect(therapist?.role).toBe("therapist");
    const [child] = await storage.getChildProfilesByUserId(caregiver!.id);
    const link = await storage.getTherapistChildLink(therapist!.id, child.id);
    expect(link).toMatchObject({ status: "active", caregiverId: caregiver!.id, childId: child.id });
    // The therapist has no family of its own.
    expect(await storage.getChildProfilesByUserId(therapist!.id)).toEqual([]);

    const lease = await post("/internal/synthetics/lease", { persona: "therapist" });
    expect(lease.json).toEqual({ publicId: "SU-013", email: syntheticEmail("SU-013"), persona: "therapist" });
  });

  it("refuses to link when a pool slot holds a non-synthetic account (SEC-2)", async () => {
    await post("/internal/synthetics/provision", { password: PASSWORD });
    const caregiver = await storage.getUserByEmail(syntheticEmail("SU-002"));
    caregiver!.email = "real-parent@example.com"; // a pool row pointing at a real account
    const { ensureSyntheticTherapistLink } = await import("../synthetics/therapistLink");

    await expect(ensureSyntheticTherapistLink(storage)).rejects.toThrow("both accounts must be synthetic addresses");
  });

  it("leases only pool personas", async () => {
    await post("/internal/synthetics/provision", { password: PASSWORD });
    expect((await post("/internal/synthetics/lease", { persona: "disposable" })).status).toBe(400);
    expect((await post("/internal/synthetics/lease", { persona: "fresh_signup" })).status).toBe(400);
  });
});

describe("disposable accounts and the sweep (1.3d)", () => {
  it("makes a leased caregiver with a child at the next free id", async () => {
    const a = await post("/internal/synthetics/provision", { password: PASSWORD, disposable: true });
    const b = await post("/internal/synthetics/provision", { password: PASSWORD, disposable: true });
    expect(a).toEqual({ status: 201, json: { publicId: "SU-900", email: syntheticEmail("SU-900"), persona: "disposable" } });
    expect(b.json.publicId).toBe("SU-901");
    const user = await storage.getUserByEmail(syntheticEmail("SU-900"));
    expect(user?.role).toBe("caregiver");
    expect(await storage.getChildProfilesByUserId(user!.id)).toHaveLength(1);
    expect(await storage.getSyntheticAccountByPublicId("SU-900")).toMatchObject({ persona: "disposable", status: "leased" });
  });

  it("deletes released disposable accounts and old signup accounts, and nothing else", async () => {
    await post("/internal/synthetics/provision", { password: PASSWORD });
    const held = await post("/internal/synthetics/provision", { password: PASSWORD, disposable: true });
    const released = await post("/internal/synthetics/provision", { password: PASSWORD, disposable: true });
    await post("/internal/synthetics/release", { publicId: released.json.publicId });
    const oldSignup = await storage.createUser({ email: syntheticSignupEmail("a".repeat(24)), passwordHash: "h", name: "s", role: "caregiver" });
    const newSignup = await storage.createUser({ email: syntheticSignupEmail("b".repeat(24)), passwordHash: "h", name: "s", role: "caregiver" });
    const lookalike = await storage.createUser({ email: "signup-short@synthetic.auxel.test", passwordHash: "h", name: "s", role: "caregiver" });
    const real = await storage.createUser({ email: "parent@example.com", passwordHash: "h", name: "p", role: "caregiver" });
    const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000);
    for (const u of [oldSignup, lookalike, real]) (await storage.getUserById(u.id))!.createdAt = twoHoursAgo;
    // A pool account whose lease ran out is still never swept.
    await post("/internal/synthetics/lease", { persona: "returning" });

    const sweep = await post("/internal/synthetics/sweep", {});

    expect(sweep.json).toEqual({ candidates: 2, deleted: 2, failed: 0 });
    expect(await storage.getSyntheticAccountByPublicId(String(released.json.publicId))).toBeUndefined();
    expect((await post("/internal/synthetics/sweep", {})).json).toEqual({ candidates: 0, deleted: 0, failed: 0 });
    expect(await storage.getUserByEmail(String(released.json.email))).toBeUndefined();
    expect(await storage.getUserById(oldSignup.id)).toBeUndefined();
    for (const kept of [String(held.json.email), newSignup.email, lookalike.email, real.email, syntheticEmail("SU-002"), syntheticEmail("SU-013")]) {
      expect(await storage.getUserByEmail(kept), kept).toBeDefined();
    }
  });
});

describe("scenario guard (SYN-2)", () => {
  const scenario = (persona: string, action: string) =>
    syntheticScenarioSchema.parse({ id: "t.guard", persona, goal: "guard test goal", steps: [{ action }] });

  it("allows deleting an account only for disposable and fresh_signup personas", () => {
    expect(() => assertScenarioActionsAllowed(scenario("disposable", "delete_account"))).not.toThrow();
    expect(() => assertScenarioActionsAllowed(scenario("fresh_signup", "delete_account"))).not.toThrow();
    expect(() => assertScenarioActionsAllowed(scenario("returning", "delete_account"))).toThrow(/allowed only for personas disposable, fresh_signup/);
  });

  it("allows the synthetic SOS (crisis emails are suppressed for synthetic households) and still denies invites", () => {
    expect(() => assertScenarioActionsAllowed(scenario("power_user", "press_child_sos"))).not.toThrow();
    expect(() => assertScenarioActionsAllowed(scenario("returning", "send_therapist_invite"))).toThrow(/denied action/);
  });
});
