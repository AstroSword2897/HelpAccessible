/** @vitest-environment node */
/**
 * S3-3 review round 4: a session whose user has been deleted is signed out, not a caregiver.
 */
import type { Request, Response } from "express";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { hashPassword } from "../auth";
import { getRuntimeSessionStore } from "../sessionStore";
import { resetStorageForTests, storage } from "../storage";
import { sessionMiddleware } from "./httpContext";

beforeEach(() => resetStorageForTests());
afterEach(() => resetStorageForTests());

async function requestWith(token: string): Promise<Request> {
  const store = getRuntimeSessionStore();
  const req = { headers: { cookie: `${store.cookieName}=${token}` } } as unknown as Request;
  await sessionMiddleware(req, {} as Response, () => undefined);
  return req;
}

async function signedInUser() {
  const user = await storage.createUser({
    email: `gone-${Math.random()}@example.com`,
    passwordHash: await hashPassword("correct horse battery staple"),
    name: "Caregiver",
    role: "caregiver",
  });
  const session = await getRuntimeSessionStore().createSession({ id: user.id, email: user.email, name: user.name });
  return { user, token: session.token };
}

describe("sessionMiddleware and a deleted user (S3-3)", () => {
  it("a live user's session signs the request in", async () => {
    const { user, token } = await signedInUser();
    const req = await requestWith(token);
    expect(req.sessionUser?.id).toBe(user.id);
  });

  it("a session that outlives its account (a sign-in that raced the deletion) does not sign the request in", async () => {
    const { user } = await signedInUser();
    await storage.deleteAccountData(user.id, []);
    // Created after the rows went: nothing removes it, only the middleware can refuse it.
    const late = await getRuntimeSessionStore().createSession({ id: user.id, email: user.email, name: user.name });

    const req = await requestWith(late.token);

    expect(req.sessionUser).toBeUndefined();
  });
});
