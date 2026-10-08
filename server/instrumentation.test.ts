import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import express from "express";
import http from "http";
import { randomUUID } from "node:crypto";
import { NodeSDK } from "@opentelemetry/sdk-node";
import { server as mswServer } from "../test/setup";
import { otelResourceAttributes, startOpenTelemetry, shutdownOpenTelemetry } from "./instrumentation";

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

// The production build bundles this module twice: dist/instrumentation.cjs (the --import preload) and a
// copy inside dist/index.cjs that the SIGTERM handler imports. Two fresh module instances model that.
describe("one OpenTelemetry SDK per process", () => {
  const original = { ...process.env };

  afterEach(async () => {
    await shutdownOpenTelemetry();
    vi.restoreAllMocks();
    process.env = { ...original };
  });

  it("a second copy of the module starts no SDK, and its shutdown stops the SDK the first copy started", async () => {
    await shutdownOpenTelemetry(); // in case the shell exported an endpoint when this file was imported
    process.env.OTEL_EXPORTER_OTLP_ENDPOINT = "http://127.0.0.1:1";
    delete process.env.OTEL_SDK_DISABLED;
    const start = vi.spyOn(NodeSDK.prototype, "start");
    const shutdown = vi.spyOn(NodeSDK.prototype, "shutdown");

    vi.resetModules();
    await import("./instrumentation"); // the preload; its module body starts the SDK
    vi.resetModules();
    const bundledCopy = await import("./instrumentation"); // what the shutdown handler loads
    await bundledCopy.shutdownOpenTelemetry();

    expect(start).toHaveBeenCalledTimes(1);
    expect(shutdown).toHaveBeenCalledTimes(1);
    expect(shutdown.mock.contexts[0]).toBe(start.mock.contexts[0]);
  }, 20_000);
});

describe("OpenTelemetry resource attributes", () => {
  const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

  it("identifies the instance with OTEL_SERVICE_INSTANCE_ID when the deployment sets one", () => {
    const deploymentId = `pod-${randomUUID()}`;

    const attrs = otelResourceAttributes({ OTEL_SERVICE_INSTANCE_ID: `  ${deploymentId}  ` });

    expect(attrs["service.instance.id"]).toBe(deploymentId);
  });

  it("gives every process start its own instance id when none is set", () => {
    const first = otelResourceAttributes({})["service.instance.id"];
    const second = otelResourceAttributes({})["service.instance.id"];

    expect(first).toMatch(UUID_V4);
    expect(second).toMatch(UUID_V4);
    expect(first).not.toBe(second);
  });
});

describe("OpenTelemetry deployment environment", () => {
  it("names the environment from DEPLOYMENT_ENVIRONMENT even when NODE_ENV is production", () => {
    const attrs = otelResourceAttributes({ NODE_ENV: "production", DEPLOYMENT_ENVIRONMENT: "staging" });

    expect(attrs["deployment.environment"]).toBe("staging");
  });

  it("falls back to NODE_ENV, then development", () => {
    expect(otelResourceAttributes({ NODE_ENV: "production" })["deployment.environment"]).toBe("production");
    expect(otelResourceAttributes({})["deployment.environment"]).toBe("development");
  });
});

describe("OpenTelemetry service version", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("reports the build's commit SHA, so series differ across deploys", () => {
    const sha = randomUUID().replace(/-/g, "").padEnd(40, "0");
    vi.stubEnv("AUXEL_BUILD_SHA", sha);

    expect(otelResourceAttributes({ npm_package_version: "1.0.0" })["service.version"]).toBe(sha);
  });

  it("reports dev from source, and lets SERVICE_VERSION override", () => {
    vi.stubEnv("AUXEL_BUILD_SHA", "");

    expect(otelResourceAttributes({ npm_package_version: "1.0.0" })["service.version"]).toBe("dev");
    const override = `canary-${randomUUID()}`;
    expect(otelResourceAttributes({ SERVICE_VERSION: ` ${override} ` })["service.version"]).toBe(override);
  });
});
