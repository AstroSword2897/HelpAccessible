import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import express from "express";
import http from "http";
import { server as mswServer } from "../test/setup";
import { startOpenTelemetry, shutdownOpenTelemetry } from "./instrumentation";

function getJson(url: string): Promise<{ status: number; body: unknown }> {
  return new Promise((resolve, reject) => {
    http
      .get(url, (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => {
          const raw = Buffer.concat(chunks).toString("utf8");
          resolve({
            status: res.statusCode ?? 0,
            body: raw ? JSON.parse(raw) : null,
          });
        });
      })
      .on("error", reject);
  });
}

describe("OpenTelemetry boot", () => {
  const original = { ...process.env };

  beforeAll(() => {
    // Local loopback health check must not hit MSW's error-on-unhandled policy.
    mswServer.close();
  });

  afterAll(() => {
    mswServer.listen({ onUnhandledRequest: "error" });
  });

  afterEach(async () => {
    await shutdownOpenTelemetry();
    process.env = { ...original };
  });

  it("does not start when OTEL_EXPORTER_OTLP_ENDPOINT is unset", () => {
    delete process.env.OTEL_EXPORTER_OTLP_ENDPOINT;
    delete process.env.OTEL_SDK_DISABLED;
    expect(() => startOpenTelemetry()).not.toThrow();
  });

  it("survives unreachable OTLP endpoint without hanging or crashing requests", async () => {
    process.env.OTEL_EXPORTER_OTLP_ENDPOINT = "http://127.0.0.1:1";
    process.env.OTEL_SERVICE_NAME = "auxel-test";
    delete process.env.OTEL_SDK_DISABLED;

    const started = Date.now();
    expect(() => startOpenTelemetry()).not.toThrow();
    expect(Date.now() - started).toBeLessThan(10_000);

    const app = express();
    app.get("/health", (_req, res) => {
      res.status(200).json({ status: "ok" });
    });
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    if (!addr || typeof addr === "string") throw new Error("expected port");

    const res = await getJson(`http://127.0.0.1:${addr.port}/health`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok" });

    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }, 20_000);
});
