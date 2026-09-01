/** @vitest-environment node */
import { describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";
import { MemoryStorage } from "../storage";
import { assertChildAccess } from "./childAccess";

function mockRes() {
  const res = {
    statusCode: 200,
    body: undefined as unknown,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(payload: unknown) {
      this.body = payload;
      return this;
    },
  } as Response & { statusCode: number; body: unknown };
  return res;
}

describe("assertChildAccess", () => {
  it("allows therapist read with active link", async () => {
    const storage = new MemoryStorage();
    const caregiver = await storage.createUser({
      email: "c@example.com",
      passwordHash: "x",
      name: "C",
      role: "caregiver",
    });
    const therapist = await storage.createUser({
      email: "t@example.com",
      passwordHash: "x",
      name: "T",
      role: "therapist",
    });
    const child = await storage.createChildProfile({
      userId: caregiver.id,
      name: "Kid",
      avatar: "a.png",
      theme: "calm",
      complexityLevel: 1,
      interfaceType: "hybrid",
    });
    await storage.createTherapistChildLink({
      therapistId: therapist.id,
      childId: child.id,
      caregiverId: caregiver.id,
      inviteId: 1,
    });

    const req = { sessionUser: { id: therapist.id, role: "therapist" }, path: "/test", method: "GET" } as Request;
    const res = mockRes();
    const ok = await assertChildAccess(req, res, storage, caregiver.id, child.id, "read");
    expect(ok).toBe(true);
  });

  it("denies therapist write", async () => {
    const storage = new MemoryStorage();
    const caregiver = await storage.createUser({
      email: "c2@example.com",
      passwordHash: "x",
      name: "C",
      role: "caregiver",
    });
    const therapist = await storage.createUser({
      email: "t2@example.com",
      passwordHash: "x",
      name: "T",
      role: "therapist",
    });
    const child = await storage.createChildProfile({
      userId: caregiver.id,
      name: "Kid",
      avatar: "a.png",
      theme: "calm",
      complexityLevel: 1,
      interfaceType: "hybrid",
    });
    await storage.createTherapistChildLink({
      therapistId: therapist.id,
      childId: child.id,
      caregiverId: caregiver.id,
      inviteId: 1,
    });

    const req = { sessionUser: { id: therapist.id, role: "therapist" }, path: "/test", method: "POST" } as Request;
    const res = mockRes();
    const ok = await assertChildAccess(req, res, storage, caregiver.id, child.id, "write");
    expect(ok).toBe(false);
    expect(res.statusCode).toBe(403);
  });
});
