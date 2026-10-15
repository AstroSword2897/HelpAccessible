import { describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app";
import { hashSessionToken } from "@shared/auth-service/sessionId";
import { SessionStoreUnavailableError, type SessionLookup } from "../src/session/types";
import { hashToken } from "../src/security/token";

function lookupOf(impl: SessionLookup): SessionLookup {
  return impl;
}

describe("POST /v1/session/verify", () => {
  it("returns 401 when cookie and bearer are absent", async () => {
    const app = createApp({
      lookup: lookupOf(async () => ({ userId: 1, email: "a@b.com", role: "caregiver" })),
    });
    const res = await request(app).post("/v1/session/verify");
    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({ code: "unauthorized", message: "Not signed in" });
    expect(res.body.requestId).toEqual(expect.any(String));
  });

  it("returns 200 SessionClaims for a valid cookie", async () => {
    const token = "a".repeat(64);
    const app = createApp({
      lookup: lookupOf(async (t) => {
        expect(t).toBe(token);
        return { userId: 7, email: "caregiver@example.com", role: "caregiver" };
      }),
    });
    const res = await request(app).post("/v1/session/verify").set("Cookie", `auxel_session=${token}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      userId: 7,
      email: "caregiver@example.com",
      role: "caregiver",
      sessionId: hashSessionToken(token),
      requestId: expect.any(String),
    });
  });

  it("accepts Bearer token when cookie is missing", async () => {
    const token = "bearer-token-value";
    const app = createApp({
      lookup: lookupOf(async (t) => {
        expect(t).toBe(token);
        return { userId: 3, email: "therapist@example.com", role: "therapist" };
      }),
    });
    const res = await request(app).post("/v1/session/verify").set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.role).toBe("therapist");
  });

  it("returns 401 for unknown token", async () => {
    const app = createApp({ lookup: lookupOf(async () => null) });
    const res = await request(app).post("/v1/session/verify").set("Cookie", "auxel_session=unknown");
    expect(res.status).toBe(401);
    expect(res.body.code).toBe("unauthorized");
  });

  it("returns 500 when the session store is unavailable", async () => {
    const app = createApp({
      lookup: lookupOf(async () => {
        throw new SessionStoreUnavailableError("redis down");
      }),
    });
    const res = await request(app).post("/v1/session/verify").set("Cookie", "auxel_session=tok");
    expect(res.status).toBe(500);
    expect(res.body.code).toBe("internal_error");
  });

  it("GET /health is liveness with no I/O", async () => {
    const app = createApp({ lookup: lookupOf(async () => null) });
    const res = await request(app).get("/health");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok" });
  });
});

describe("hashToken", () => {
  it("matches SHA-256 hex of the raw token", () => {
    // FIPS 180-2 known answer: any other algorithm or encoding fails, so this pins parity with the monolith.
    expect(hashToken("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
});
