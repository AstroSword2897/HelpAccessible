/** HTTP-level integration coverage for the internal sample/telemetry/pronunciation routes. */
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { rmSync } from "fs";
import { join } from "path";
import { eq } from "drizzle-orm";
import { voiceEnrollments } from "@shared/voiceSchema";
import { createVoiceApiApp } from "./app";

const hasVoiceDatabase = Boolean(process.env.VOICE_API_DATABASE_URL?.trim());
const describeWithDatabase = hasVoiceDatabase ? describe : describe.skip;
const OBJECT_STORE_ROOT = join(process.cwd(), "uploads", "object-store");
const TOKEN = "internal-routes-test-token";

let server: Server | undefined;

async function start(): Promise<string> {
  const app = createVoiceApiApp({
    token: TOKEN,
    upstreamUrl: "http://unused-in-this-suite:8080",
    upstreamTimeoutMs: 2_000,
  });
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server!.once("listening", resolve));
  const address = server.address() as AddressInfo;
  return `http://127.0.0.1:${address.port}`;
}

describeWithDatabase("voice-api internal routes", () => {
  let database: NonNullable<typeof import("./db").voiceDb>;
  let pool: NonNullable<typeof import("./db").voicePool>;

  beforeAll(async () => {
    const dbModule = await import("./db");
    if (!dbModule.voiceDb || !dbModule.voicePool) throw new Error("voice database unavailable");
    database = dbModule.voiceDb;
    pool = dbModule.voicePool;
  });

  afterAll(async () => {
    await pool?.end();
  });

  afterEach(async () => {
    if (server) await new Promise<void>((resolve) => server!.close(() => resolve()));
    server = undefined;
    rmSync(OBJECT_STORE_ROOT, { recursive: true, force: true });
  });

  it("rejects internal routes without the service token", async () => {
    const baseUrl = await start();
    const response = await fetch(`${baseUrl}/internal/samples/1`);
    expect(response.status).toBe(401);
  });

  it("stores and reads a sample over HTTP", async () => {
    const baseUrl = await start();
    const childId = 730_001;

    const put = await fetch(`${baseUrl}/internal/samples/${childId}`, {
      method: "PUT",
      headers: { authorization: `Bearer ${TOKEN}`, "content-type": "audio/wav" },
      body: Buffer.from("http-sample-audio"),
    });
    expect(put.status).toBe(204);

    const get = await fetch(`${baseUrl}/internal/samples/${childId}`, {
      headers: { authorization: `Bearer ${TOKEN}` },
    });
    expect(get.status).toBe(200);
    expect(Buffer.from(await get.arrayBuffer()).toString()).toBe("http-sample-audio");

    const del = await fetch(`${baseUrl}/internal/samples/${childId}`, {
      method: "DELETE",
      headers: { authorization: `Bearer ${TOKEN}` },
    });
    expect(del.status).toBe(204);
    const afterDelete = await fetch(`${baseUrl}/internal/samples/${childId}`, {
      headers: { authorization: `Bearer ${TOKEN}` },
    });
    expect(afterDelete.status).toBe(404);
  });

  it("reports consent_required for usage events before consent exists", async () => {
    const baseUrl = await start();
    const childId = 730_002;

    const response = await fetch(`${baseUrl}/internal/telemetry/usage-events`, {
      method: "POST",
      headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" },
      body: JSON.stringify({ childId, eventType: "tts_requested", provider: "browser" }),
    });
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ ok: false, reason: "consent_required" });
  });

  it("records a system event over HTTP", async () => {
    const baseUrl = await start();
    const response = await fetch(`${baseUrl}/internal/telemetry/system-events`, {
      method: "POST",
      headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" },
      body: JSON.stringify({ component: "node_proxy", eventType: "request_completed", provider: "server" }),
    });
    expect(response.status).toBe(204);
  });

  it("upserts, lists, and deletes a pronunciation override over HTTP", async () => {
    const baseUrl = await start();
    const childId = 730_003;
    const term = `http-term-${childId}`;

    const created = await fetch(`${baseUrl}/internal/pronunciation-overrides`, {
      method: "POST",
      headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" },
      body: JSON.stringify({ childId, term, spoken: "http form", source: "caregiver" }),
    });
    expect(created.status).toBe(200);
    const createdRow = (await created.json()) as { id: number };

    const listed = await fetch(`${baseUrl}/internal/pronunciation-overrides?childId=${childId}`, {
      headers: { authorization: `Bearer ${TOKEN}` },
    });
    const rows = (await listed.json()) as Array<{ id: number }>;
    expect(rows.some((row) => row.id === createdRow.id)).toBe(true);

    const deleted = await fetch(
      `${baseUrl}/internal/pronunciation-overrides/${createdRow.id}?childId=${childId}`,
      { method: "DELETE", headers: { authorization: `Bearer ${TOKEN}` } },
    );
    expect(deleted.status).toBe(204);
  });

  it("cleans up enrollment rows created by this suite", async () => {
    await database
      .delete(voiceEnrollments)
      .where(eq(voiceEnrollments.childId, 730_001));
  });
});
