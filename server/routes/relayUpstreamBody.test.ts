/** @vitest-environment node */
import express from "express";
import http from "node:http";
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { server as mswServer } from "../../test/setup";
import { relayUpstreamBody } from "./relayUpstreamBody";

type Reply = { status: number; contentType: string | undefined; body: string };

/** Serves one relayed upstream reply and reads it back over HTTP. */
async function relay(status: number, text: string): Promise<Reply> {
  const app = express();
  app.get("/", (_req, res) => relayUpstreamBody(res, status, text));
  const server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const { port } = server.address() as { port: number };
  try {
    return await new Promise<Reply>((resolve, reject) => {
      http
        .get({ hostname: "127.0.0.1", port, path: "/" }, (res) => {
          let body = "";
          res.on("data", (c) => (body += c));
          res.on("end", () => resolve({ status: res.statusCode ?? 0, contentType: res.headers["content-type"], body }));
        })
        .on("error", reject);
    });
  } finally {
    await new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())));
  }
}

beforeAll(() => mswServer.close());
afterAll(() => mswServer.listen({ onUnhandledRequest: "error" }));

describe("relayUpstreamBody (VERIFY-7)", () => {
  it("sends a non-JSON body as text/plain, never text/html, with the bytes unchanged", async () => {
    const html = "<!doctype html><script>alert(1)</script>";

    await expect(relay(500, html)).resolves.toEqual({ status: 500, contentType: "text/plain; charset=utf-8", body: html });
  });

  it("sends a JSON body as JSON", async () => {
    const reply = await relay(201, JSON.stringify({ id: 7, items: [1, 2] }));

    expect(reply.status).toBe(201);
    expect(reply.contentType).toMatch(/^application\/json/);
    expect(JSON.parse(reply.body)).toEqual({ id: 7, items: [1, 2] });
  });

  it("sends only the status for an empty body", async () => {
    await expect(relay(204, "")).resolves.toEqual({ status: 204, contentType: undefined, body: "" });
  });
});
