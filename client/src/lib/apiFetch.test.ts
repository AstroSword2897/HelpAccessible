/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, apiFetch } from "./apiFetch";

describe("apiFetch", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("normalizes network failures to ApiError(0)", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    );
    await expect(apiFetch("/api/x")).rejects.toMatchObject({
      name: "ApiError",
      status: 0,
      message: "Failed to fetch",
    });
  });

  it("uses server message on 401 instead of hardcoding Unauthorized", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ message: "Session expired, please log in again" }), {
          status: 401,
          headers: { "Content-Type": "application/json" },
        }),
      ),
    );
    await expect(apiFetch("/api/x", { on401: "throw" })).rejects.toMatchObject({
      status: 401,
      message: "Session expired, please log in again",
    });
  });

  it("attaches parsed body on non-OK responses", async () => {
    const body = { message: "Invalid", fieldErrors: { pin: "too short" } };
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify(body), {
          status: 400,
          headers: { "Content-Type": "application/json" },
        }),
      ),
    );
    try {
      await apiFetch("/api/x");
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(ApiError);
      expect((err as ApiError).body).toEqual(body);
      expect((err as ApiError).message).toBe("Invalid");
    }
  });

  it("throws ApiError when success response is not JSON", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response("ok", { status: 200, headers: { "Content-Type": "text/plain" } }),
      ),
    );
    await expect(apiFetch("/api/x")).rejects.toMatchObject({
      status: 200,
      message: "Expected JSON response",
    });
  });

  it("returns undefined for 204", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(null, { status: 204 })),
    );
    await expect(apiFetch("/api/x")).resolves.toBeUndefined();
  });
});
