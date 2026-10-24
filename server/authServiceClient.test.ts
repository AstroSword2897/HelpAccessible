/** @vitest-environment node */
import { afterEach, describe, expect, it, vi } from "vitest";

const originalEnv = { ...process.env };

afterEach(() => {
  process.env = { ...originalEnv };
  vi.resetModules();
});

describe("authServiceClient.verifySession", () => {
  it("parses a 200 SessionClaims body", async () => {
    process.env.AUTH_SERVICE_URL = "http://auth.example:4001";
    const { verifySession } = await import("./authServiceClient");
    const claims = {
      userId: 1,
      email: "caregiver@example.com",
      role: "caregiver" as const,
      sessionId: "sess_abc",
      requestId: "req-1",
    };
    const result = await verifySession({
      cookieToken: "raw-token",
      requestId: "req-1",
      fetchImpl: async (url, init) => {
        expect(String(url)).toBe("http://auth.example:4001/v1/session/verify");
        expect((init as RequestInit).method).toBe("POST");
        const headers = new Headers((init as RequestInit).headers);
        expect(headers.get("Cookie")).toBe("auxel_session=raw-token");
        expect(headers.get("X-Request-ID")).toBe("req-1");
        return new Response(JSON.stringify(claims), { status: 200, headers: { "Content-Type": "application/json" } });
      },
    });
    expect(result).toEqual({ ok: true, claims });
  });

  it("sends the service token on every verify call (B6)", async () => {
    process.env.AUTH_SERVICE_URL = "http://auth.example:4001";
    process.env.AUTH_SERVICE_TOKEN = "auth-service-token-0123456";
    const { verifySession } = await import("./authServiceClient");
    let token: string | null = null;
    await verifySession({
      cookieToken: "raw-token",
      fetchImpl: async (_url, init) => {
        token = new Headers((init as RequestInit).headers).get("x-auxel-service-token");
        return new Response(JSON.stringify({ code: "unauthorized", message: "x", requestId: "r" }), { status: 401 });
      },
    });
    expect(token).toBe("auth-service-token-0123456");
  });

  it("maps 401 + Error envelope to unauthorized", async () => {
    process.env.AUTH_SERVICE_URL = "http://auth.example:4001";
    const { verifySession } = await import("./authServiceClient");
    const result = await verifySession({
      cookieToken: "bad",
      fetchImpl: async () =>
        new Response(
          JSON.stringify({ code: "unauthorized", message: "Not signed in", requestId: "r" }),
          { status: 401 },
        ),
    });
    expect(result).toEqual({ ok: false, kind: "unauthorized" });
  });

  it("maps fetch abort to upstream timeout", async () => {
    process.env.AUTH_SERVICE_URL = "http://auth.example:4001";
    const { verifySession } = await import("./authServiceClient");
    const err = Object.assign(new Error("aborted"), { name: "AbortError" });
    const result = await verifySession({
      cookieToken: "tok",
      fetchImpl: async () => {
        throw err;
      },
    });
    expect(result).toEqual({ ok: false, kind: "upstream", reason: "timeout" });
  });

  it("maps 500 to upstream error", async () => {
    process.env.AUTH_SERVICE_URL = "http://auth.example:4001";
    const { verifySession } = await import("./authServiceClient");
    const result = await verifySession({
      cookieToken: "tok",
      fetchImpl: async () =>
        new Response(JSON.stringify({ code: "internal_error", message: "Internal Server Error", requestId: "r" }), {
          status: 500,
        }),
    });
    expect(result).toEqual({ ok: false, kind: "upstream", reason: "error" });
  });

  it("maps malformed 200 JSON to contract_mismatch", async () => {
    process.env.AUTH_SERVICE_URL = "http://auth.example:4001";
    const { verifySession } = await import("./authServiceClient");
    const result = await verifySession({
      cookieToken: "tok",
      fetchImpl: async () => new Response(JSON.stringify({ userId: "nope" }), { status: 200 }),
    });
    expect(result).toEqual({ ok: false, kind: "upstream", reason: "contract_mismatch" });
  });

  it("maps malformed 401 body to contract_mismatch", async () => {
    process.env.AUTH_SERVICE_URL = "http://auth.example:4001";
    const { verifySession } = await import("./authServiceClient");
    const result = await verifySession({
      cookieToken: "tok",
      fetchImpl: async () => new Response("nope", { status: 401 }),
    });
    expect(result).toEqual({ ok: false, kind: "upstream", reason: "contract_mismatch" });
  });
});
