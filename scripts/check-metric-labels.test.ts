/** @vitest-environment node */
/**
 * 4.4: the metric-label check passes on the repository and fails, naming the cause, on each kind of violation. The
 * violations are written as real source files and parsed the same way as the repository's metrics.
 */
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { checkMetricLabels, forbiddenReason, loadRegistry, sourceInstruments, type Registry } from "./check-metric-labels";

const registry = loadRegistry();
let dir: string | undefined;

afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = undefined;
});

/** A throwaway repository root with one server file holding `body`. */
function repoWith(body: string): string {
  dir = mkdtempSync(path.join(tmpdir(), "metric-labels-"));
  for (const d of ["server", "shared", "test/synthetics/runner"]) mkdirSync(path.join(dir, d), { recursive: true });
  writeFileSync(path.join(dir, "server/m.ts"), `import { metrics } from "@opentelemetry/api";\nconst m = metrics.getMeter("auxel");\n${body}\n`);
  return dir;
}

function withMetric(name: string, labels: string[]): Registry {
  return { ...registry, metrics: [{ name, kind: "counter", unit: null, labels, owner: "on-call", source: "server/m.ts" }] };
}

describe("metric-label check (4.4)", () => {
  it("passes on the repository: every metric registered, every label declared and allowed", () => {
    const instruments = sourceInstruments();
    expect(instruments.length).toBeGreaterThanOrEqual(84);
    expect(checkMetricLabels(registry, instruments)).toEqual([]);
  });

  it("fails on a forbidden key even when the registry declares it", () => {
    const root = repoWith(`const c = m.createCounter("talk.taps");\nexport const f = (id: number) => c.add(1, { child_id: id });`);
    const problems = checkMetricLabels(withMetric("talk.taps", ["child_id"]), sourceInstruments(root));
    expect(problems).toContain('server/m.ts: talk.taps uses forbidden label "child_id" (a person, session or request, by id, hash, name or email)');
    expect(problems.some((p) => p.startsWith('registry declares forbidden label "child_id"'))).toBe(true);
  });

  it("fails on a camelCase id and on free text", () => {
    const root = repoWith(`const c = m.createCounter("talk.taps");\nexport const f = (a: number, t: string) => c.add(1, { childId: a, message: t });`);
    const problems = checkMetricLabels(withMetric("talk.taps", []), sourceInstruments(root));
    expect(problems.filter((p) => p.includes("forbidden label"))).toHaveLength(2);
  });

  it("fails on a metric missing from the registry and on an undeclared label", () => {
    const root = repoWith(`const c = m.createCounter("talk.new_thing");\nexport const f = () => c.add(1, { outcome: "success" });`);
    const problems = checkMetricLabels(withMetric("talk.taps", []), sourceInstruments(root));
    expect(problems).toContain("server/m.ts: metric talk.new_thing is not in docs/observability/metric-registry.json");
    expect(problems).toContain("registry lists talk.taps, which no source file creates (remove it or restore the metric)");
    const declaredNoLabels = checkMetricLabels(withMetric("talk.new_thing", []), sourceInstruments(root));
    expect(declaredNoLabels).toEqual(['server/m.ts: talk.new_thing uses label "outcome", not declared for it in the registry']);
  });

  it("fails when the label keys are computed at runtime", () => {
    const root = repoWith(`const c = m.createCounter("talk.taps");\nexport const f = (attrs: Record<string, string>) => c.add(1, attrs);`);
    expect(checkMetricLabels(withMetric("talk.taps", []), sourceInstruments(root))).toEqual([
      "server/m.ts: talk.taps has label keys that cannot be determined statically",
    ]);
  });

  it.each(["outcome", "store", "http.route", "http_route", "db.operation.name", "db_operation_name", "error.type", "failure_code", "trigger_type", "valid"])(
    "allows %s (fixed-set labels and auto-instrumentation keys)",
    (key) => expect(forbiddenReason(key, registry)).toBeNull(),
  );

  it.each(["child_id", "childId", "child.id", "user", "userId", "caregiver_email", "session_id", "request.id", "household_hash", "email", "message", "error", "note", "commit", "git_sha", "name", "url.full", "client.address", "enduser.id"])(
    "forbids %s",
    (key) => expect(forbiddenReason(key, registry)).not.toBeNull(),
  );
});
