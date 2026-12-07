/** @vitest-environment node */
/**
 * 3.7 (V1 plan Part 3): the collector drops forbidden label keys from every metric before export.
 *
 * 1. Static: deploy/observability/otel-collector.yaml has the processor on the metrics pipeline, and its delete
 *    actions are exactly the registry's forbidden keys and patterns (docs/observability/metric-registry.json).
 * 2. Runtime: the real collector (otelcol-contrib, path in OTELCOL_CONTRIB) runs that processor block on data points
 *    carrying forbidden and allowed keys, and the exported points keep only the allowed ones. Without the binary
 *    this part is skipped and says so; CI installs it (.github/workflows/observability-rules.yml).
 */
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parse, stringify } from "yaml";
import { server as mswServer } from "../../../test/setup";

const ROOT = path.resolve(__dirname, "../../..");
const CONFIG = path.join(ROOT, "deploy/observability/otel-collector.yaml");
const REGISTRY = path.join(ROOT, "docs/observability/metric-registry.json");
const PROCESSOR = "attributes/drop-forbidden-labels";
const RESOURCE_PROCESSOR = "resource/drop-local-identity";
const BINARY = process.env.OTELCOL_CONTRIB ?? "";

type Action = { key?: string; pattern?: string; action: string };
type CollectorConfig = {
  processors: Record<string, { actions?: Action[]; attributes?: Action[] }>;
  service: { pipelines: Record<string, { processors: string[] }> };
};
type Registry = { forbiddenLabelKeys: string[]; forbiddenLabelPatterns: { pattern: string; ignoreCase: boolean }[] };

const config = parse(readFileSync(CONFIG, "utf8")) as CollectorConfig;
const registry = JSON.parse(readFileSync(REGISTRY, "utf8")) as Registry;

describe("collector label scrubber: configuration (3.7)", () => {
  it("runs on the metrics pipeline before batching", () => {
    expect(config.service.pipelines.metrics.processors).toEqual([RESOURCE_PROCESSOR, PROCESSOR, "batch"]);
  });

  it("removes local machine and command identity from every telemetry pipeline", () => {
    const expected = ["host.id", "host.name", "process.command_args", "process.owner"];
    expect(config.processors[RESOURCE_PROCESSOR].attributes).toEqual(
      expected.map((key) => ({ key, action: "delete" })),
    );
    for (const pipeline of ["logs", "metrics", "traces"]) {
      expect(config.service.pipelines[pipeline].processors[0]).toBe(RESOURCE_PROCESSOR);
    }
  });

  it("deletes exactly the registry's forbidden keys and patterns", () => {
    const actions = config.processors[PROCESSOR].actions ?? [];
    expect(actions.every((a) => a.action === "delete")).toBe(true);
    expect(actions.filter((a) => a.key).map((a) => a.key)).toEqual(registry.forbiddenLabelKeys);
    expect(actions.filter((a) => a.pattern).map((a) => a.pattern)).toEqual(
      registry.forbiddenLabelPatterns.map((p) => (p.ignoreCase ? `(?i)${p.pattern}` : p.pattern)),
    );
  });
});

// spokenText and replyMessage are caught only by the camelCase rule, so each rule is exercised on its own.
const FORBIDDEN = ["child_id", "childId", "child.id", "userId", "caregiver_email", "session.id", "message", "error", "name", "url.full", "git_sha", "spokenText", "replyMessage"];
const ALLOWED = ["outcome", "operation", "store", "http.route", "db.operation.name", "error.type", "failure_code"];

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = createServer();
    s.once("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const port = (s.address() as { port: number }).port;
      s.close(() => resolve(port));
    });
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

async function until<T>(probe: () => Promise<T | undefined> | T | undefined, ms: number): Promise<T | undefined> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const value = await probe();
    if (value !== undefined) return value;
    await sleep(100);
  }
  return undefined;
}

const HAVE_BINARY = Boolean(BINARY) && existsSync(BINARY);

// CI sets REQUIRE_OTELCOL=1 so a missing binary fails instead of skipping the runtime proof.
it.runIf(process.env.REQUIRE_OTELCOL === "1")("the collector binary is present when the runtime proof is required", () => {
  expect(HAVE_BINARY, `OTELCOL_CONTRIB=${BINARY || "(unset)"}`).toBe(true);
});

describe.skipIf(!HAVE_BINARY)("collector label scrubber: the real collector (3.7)", () => {
  let dir = "";
  let collector: ChildProcess | undefined;

  // The suite-wide MSW server would intercept the request to the local collector.
  beforeAll(() => mswServer.close());
  afterAll(() => {
    mswServer.listen({ onUnhandledRequest: "error" });
    collector?.kill("SIGTERM");
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  it("exports data points with every forbidden key removed and every allowed key kept", async () => {
    dir = mkdtempSync(path.join(tmpdir(), "collector-scrub-"));
    const httpPort = await freePort();
    const prometheusPort = await freePort();
    const out = path.join(dir, "out.json");
    const testConfig = {
      receivers: { otlp: { protocols: { http: { endpoint: `127.0.0.1:${httpPort}` } } } },
      processors: { [PROCESSOR]: config.processors[PROCESSOR] },
      exporters: {
        file: { path: out },
        prometheus: { endpoint: `127.0.0.1:${prometheusPort}`, namespace: "auxel" },
      },
      service: {
        telemetry: { metrics: { level: "none" }, logs: { level: "warn" } },
        pipelines: { metrics: { receivers: ["otlp"], processors: [PROCESSOR], exporters: ["file", "prometheus"] } },
      },
    };
    writeFileSync(path.join(dir, "config.yaml"), stringify(testConfig));
    collector = spawn(BINARY, [`--config=${path.join(dir, "config.yaml")}`], { stdio: "ignore" });

    const attributes = [...FORBIDDEN, ...ALLOWED].map((key) => ({ key, value: { stringValue: "x" } }));
    const body = JSON.stringify({
      resourceMetrics: [
        {
          resource: { attributes: [{ key: "service.name", value: { stringValue: "auxel" } }] },
          scopeMetrics: [
            {
              scope: { name: "collector-scrub-test" },
              metrics: [
                {
                  name: "talk.operations",
                  sum: { aggregationTemporality: 2, isMonotonic: true, dataPoints: [{ asInt: "1", timeUnixNano: `${Date.now()}000000`, attributes }] },
                },
              ],
            },
          ],
        },
      ],
    });
    const accepted = await until(async () => {
      try {
        const res = await fetch(`http://127.0.0.1:${httpPort}/v1/metrics`, { method: "POST", headers: { "Content-Type": "application/json" }, body });
        return res.ok ? true : undefined;
      } catch {
        return undefined; // not listening yet
      }
    }, 15_000);
    expect(accepted, "the collector accepted the metrics").toBe(true);

    const exported = await until(() => (existsSync(out) && readFileSync(out, "utf8").trim() ? readFileSync(out, "utf8") : undefined), 15_000);
    expect(exported, "the collector exported the metrics").toBeDefined();
    const line = JSON.parse(exported!.trim().split("\n")[0]) as {
      resourceMetrics: { scopeMetrics: { metrics: { sum: { dataPoints: { attributes: { key: string }[] }[] } }[] }[] }[];
    };
    const keys = line.resourceMetrics[0].scopeMetrics[0].metrics[0].sum.dataPoints[0].attributes.map((a) => a.key).sort();
    expect(keys).toEqual([...ALLOWED].sort());

    const scrape = await until(async () => {
      try {
        const res = await fetch(`http://127.0.0.1:${prometheusPort}/metrics`);
        const text = await res.text();
        return res.ok && text.includes("auxel_talk_operations_total") ? text : undefined;
      } catch {
        return undefined;
      }
    }, 15_000);
    expect(scrape, "Prometheus can scrape the collector exporter and see the test metric").toContain(
      "auxel_talk_operations_total",
    );
  }, 40_000);
});
