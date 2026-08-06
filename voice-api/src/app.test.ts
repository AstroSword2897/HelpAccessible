import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { server as mswServer } from "../../test/setup";
import { createVoiceApiApp } from "./app";

let server: Server | undefined;

beforeAll(() => mswServer.close());
afterAll(() => mswServer.listen({ onUnhandledRequest: "error" }));

afterEach(async () => {
  if (server) await new Promise<void>((resolve) => server!.close(() => resolve()));
  server = undefined;
});

async function start(fetchImpl: typeof fetch): Promise<string> {
  const app = createVoiceApiApp({
    token: "test-service-token",
    upstreamUrl: "http://python-voice:8080",
    upstreamTimeoutMs: 2_000,
    fetchImpl,
  });
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server!.once("listening", resolve));
  const address = server.address() as AddressInfo;
  return `http://127.0.0.1:${address.port}`;
}

describe("voice-api inference boundary", () => {
  it("keeps health public and forwards the upstream contract", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { "content-type": "application/json" },
    })) as unknown as typeof fetch;
    const baseUrl = await start(fetchImpl);

    const response = await fetch(`${baseUrl}/health`);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ ok: true });
    expect(response.headers.get("x-auxel-voice-api")).toBe("1");
  });

  it("rejects protected requests without the service token", async () => {
    const fetchImpl = vi.fn() as unknown as typeof fetch;
    const baseUrl = await start(fetchImpl);

    const response = await fetch(`${baseUrl}/warmup`, { method: "POST" });

    expect(response.status).toBe(401);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("forwards authenticated multipart synthesis and streaming headers", async () => {
    const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      expect(init?.headers && new Headers(init.headers).get("content-type")).toContain("multipart/form-data");
      expect(Buffer.isBuffer(init?.body)).toBe(true);
      return new Response(Buffer.from("AUX1-audio"), {
        status: 200,
        headers: {
          "content-type": "application/x-auxel-tts-stream",
          "x-auxel-tts-stream": "auxel-v1",
        },
      });
    }) as unknown as typeof fetch;
    const baseUrl = await start(fetchImpl);

    const response = await fetch(`${baseUrl}/synthesize/stream`, {
      method: "POST",
      headers: {
        authorization: "Bearer test-service-token",
        "content-type": "multipart/form-data; boundary=test",
      },
      body: "--test--\r\n",
    });

    expect(response.status).toBe(200);
    expect(response.headers.get("x-auxel-tts-stream")).toBe("auxel-v1");
    expect(Buffer.from(await response.arrayBuffer()).toString()).toBe("AUX1-audio");
  });

  it("returns a bounded gateway error when Python is unavailable", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error("private upstream detail");
    }) as unknown as typeof fetch;
    const baseUrl = await start(fetchImpl);

    const response = await fetch(`${baseUrl}/health`);

    expect(response.status).toBe(502);
    await expect(response.json()).resolves.toEqual({ error: "voice upstream unavailable" });
  });
});
