/** @vitest-environment node */
// docs/OBSERVABILITY.md "Trace privacy": incoming query strings reach trace storage only with sensitive values
// redacted (GHSA-3v2p-hm54-8qcq). Runs the real HTTP instrumentation against a local server and reads the exported span.
import { createRequire } from "node:module";
import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { HttpInstrumentation } from "@opentelemetry/instrumentation-http";
import { node, tracing } from "@opentelemetry/sdk-node";
import { server as mswServer } from "../../test/setup";
import { httpInstrumentationConfig } from "./httpTracePrivacy";

const exporter = new tracing.InMemorySpanExporter();
const provider = new node.NodeTracerProvider({ spanProcessors: [new tracing.SimpleSpanProcessor(exporter)] });
const instrumentation = new HttpInstrumentation(httpInstrumentationConfig);
let server: Server;
let port = 0;
let http: typeof import("node:http");

beforeAll(async () => {
  mswServer.close();
  instrumentation.setTracerProvider(provider);
  instrumentation.enable();
  // Loaded through require after enable(), so the instrumentation's module hook patches it.
  http = createRequire(import.meta.url)("node:http") as typeof import("node:http");
  server = http.createServer((_req, res) => res.end("ok"));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  port = (server.address() as { port: number }).port;
});
afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  instrumentation.disable();
  await provider.shutdown();
  mswServer.listen({ onUnhandledRequest: "error" });
});
beforeEach(() => exporter.reset());

async function serverSpanQuery(pathAndQuery: string): Promise<string> {
  await new Promise<void>((resolve, reject) => {
    http.get({ host: "127.0.0.1", port, path: pathAndQuery }, (res) => {
      res.resume();
      res.on("end", () => resolve());
    }).on("error", reject);
  });
  await provider.forceFlush();
  const span = exporter.getFinishedSpans().find((s) => s.kind === 1 /* SERVER */);
  expect(span, "a server span was exported").toBeDefined();
  return String(span!.attributes["url.query"] ?? "");
}

describe("incoming query strings in server spans", () => {
  it.each([
    ["the therapist invite token", "/dashboard/therapist/accept?token=fakeinvitetoken", "fakeinvitetoken"],
    ["the reset link's email", "/forgot-password?email=parent%40example.org", "parent"],
    ["a returnTo that carries the invite token", `/login?returnTo=${encodeURIComponent("/dashboard/therapist/accept?token=fakeinvitetoken")}`, "fakeinvitetoken"],
    ["a child's routine payload", "/play/routine?data=eyJjaGlsZCI6Ik1heWEifQ", "eyJjaGlsZCI6Ik1heWEifQ"],
    ["a cloud signature (library default, kept)", "/download?X-Amz-Signature=abc123sig", "abc123sig"],
  ])("redacts %s", async (_label, url, secret) => {
    const query = await serverSpanQuery(url);
    expect(query).toContain("REDACTED");
    expect(query).not.toContain(secret);
  });

  it("keeps a harmless parameter readable (childId is an internal number)", async () => {
    expect(await serverSpanQuery("/api/behavior-events?childId=42")).toBe("childId=42");
  });
});

describe("the app's OpenTelemetry setup uses this config", () => {
  it("passes the full redaction list (library defaults + app parameters) to the HTTP instrumentation", async () => {
    const { autoInstrumentations } = await import("../instrumentation");
    const all = autoInstrumentations();
    try {
      const httpInst = all.find((i) => i.instrumentationName === "@opentelemetry/instrumentation-http");
      expect(httpInst, "HTTP instrumentation is enabled").toBeDefined();
      const list = (httpInst!.getConfig() as { redactedQueryParamsServer?: string[] }).redactedQueryParamsServer ?? [];
      expect(list).toEqual(expect.arrayContaining(["token", "email", "returnTo", "data", "sig", "X-Amz-Signature"]));
    } finally {
      for (const i of all) i.disable();
    }
  });
});
