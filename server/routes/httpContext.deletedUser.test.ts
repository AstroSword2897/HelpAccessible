/** @vitest-environment node */
/**
 * S3-3 review round 4: a session whose user has been deleted is signed out, not a caregiver.
 *
 * The Redis session store (production) does not check that the user exists when it creates a
 * session, so a sign-in that races an account's deletion can leave one behind after the revokes.
 * (The database-backed store refuses to create it.) The store is stubbed to return such a session.
 */
import type { Request, Response } from "express";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hashPassword } from "../auth";
import type { RuntimeSession } from "../sessionStore";
import { resetStorageForTests, storage } from "../storage";
import { sessionMiddleware } from "./httpContext";

const sessions = vi.hoisted(() => new Map<string, unknown>());

vi.mock("../sessionStore", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../sessionStore")>();
  return {
    ...actual,
    getRuntimeSessionStore: () => ({
      cookieName: "sid",
      defaultMaxAgeMs: 1000,
      getSession: async (token: string) => (sessions.get(token) as RuntimeSession | undefined) ?? null,
    }),
  };
});

beforeEach(() => {
  resetStorageForTests();
  sessions.clear();
});
afterEach(() => resetStorageForTests());

async function requestWith(token: string): Promise<Request> {
  const req = { headers: { cookie: `sid=${token}` } } as unknown as Request;
  await sessionMiddleware(req, {} as Response, () => undefined);
  return req;
}

async function caregiver() {
  return storage.createUser({
    email: `gone-${Math.random()}@example.com`,
    passwordHash: await hashPassword("correct horse battery staple"),
    name: "Caregiver",
    role: "caregiver",
  });
}

function sessionFor(user: { id: number; email: string; name: string }, token: string) {
  sessions.set(token, {
    token,
    user: { id: user.id, email: user.email, name: user.name },
    expiresAt: new Date(Date.now() + 60_000),
  });
}

describe("sessionMiddleware and a deleted user (S3-3)", () => {
  it("a live user's session signs the request in", async () => {
    const user = await caregiver();
    sessionFor(user, "live");
    expect((await requestWith("live")).sessionUser?.id).toBe(user.id);
  });

  it("a session that outlives its account (a sign-in that raced the deletion) does not sign the request in", async () => {
    const user = await caregiver();
    await storage.deleteAccountData(user.id, []);
    sessionFor(user, "late");

    expect((await requestWith("late")).sessionUser).toBeUndefined();
  });
});
