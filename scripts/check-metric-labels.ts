/**
 * 4.4 (V1 plan Part 4): every metric the code creates is in docs/observability/metric-registry.json, uses only the
 * label keys declared for it there, and no key matches a forbidden rule (ids, names, emails, free text, commits,
 * error messages). Label keys must be statically known: a key computed at runtime cannot be checked, so it fails.
 *
 * The instruments are read from source with the same parser the dashboard check uses
 * (scripts/ci-dashboard-queries.mjs), over every non-test file that creates one.
 *
 * Usage: npx tsx scripts/check-metric-labels.ts   (npm run check:metric-labels)
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { instrumentSourceFiles, instrumentsFromTs } from "./ci-dashboard-queries.mjs";

export type ForbiddenPattern = { pattern: string; ignoreCase: boolean; why: string };
export type RegistryMetric = { name: string; kind: string; unit: string | null; labels: string[]; owner: string; source: string };
export type Registry = { forbiddenLabelKeys: string[]; forbiddenLabelPatterns: ForbiddenPattern[]; metrics: RegistryMetric[] };
/** An instrument as found in source; `labels` is null when its keys cannot be determined statically. */
export type SourceInstrument = { name: string; kind: string; unit?: string; labels: Set<string> | null; source: string };

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const REGISTRY_PATH = path.join(ROOT, "docs/observability/metric-registry.json");

export function loadRegistry(file = REGISTRY_PATH): Registry {
  return JSON.parse(readFileSync(file, "utf8")) as Registry;
}

/** Why `key` is forbidden, or null when it is allowed. */
export function forbiddenReason(key: string, registry: Pick<Registry, "forbiddenLabelKeys" | "forbiddenLabelPatterns">): string | null {
  if (registry.forbiddenLabelKeys.includes(key)) return "a forbidden key";
  for (const rule of registry.forbiddenLabelPatterns) {
    if (new RegExp(rule.pattern, rule.ignoreCase ? "i" : "").test(key)) return rule.why;
  }
  return null;
}

export function sourceInstruments(root = ROOT): SourceInstrument[] {
  return instrumentSourceFiles(root).flatMap((rel: string) =>
    (instrumentsFromTs(path.join(root, rel)) as Omit<SourceInstrument, "source">[]).map((i) => ({ ...i, source: rel })),
  );
}

export function checkMetricLabels(registry: Registry, instruments: readonly SourceInstrument[]): string[] {
  const problems: string[] = [];
  const declared = new Map<string, RegistryMetric>();
  for (const m of registry.metrics) {
    if (declared.has(m.name)) problems.push(`registry lists ${m.name} twice`);
    declared.set(m.name, m);
    for (const key of m.labels) {
      const why = forbiddenReason(key, registry);
      if (why) problems.push(`registry declares forbidden label "${key}" on ${m.name} (${why})`);
    }
  }
  const seen = new Set<string>();
  for (const inst of instruments) {
    seen.add(inst.name);
    const entry = declared.get(inst.name);
    if (!entry) {
      problems.push(`${inst.source}: metric ${inst.name} is not in docs/observability/metric-registry.json`);
    } else if (entry.kind !== inst.kind || (entry.unit ?? null) !== (inst.unit ?? null)) {
      problems.push(`${inst.source}: ${inst.name} is a ${inst.kind} (${inst.unit ?? "no unit"}) but the registry says ${entry.kind} (${entry.unit ?? "no unit"})`);
    }
    if (inst.labels === null) {
      problems.push(`${inst.source}: ${inst.name} has label keys that cannot be determined statically`);
      continue;
    }
    for (const key of inst.labels) {
      const why = forbiddenReason(key, registry);
      if (why) problems.push(`${inst.source}: ${inst.name} uses forbidden label "${key}" (${why})`);
      else if (entry && !entry.labels.includes(key)) problems.push(`${inst.source}: ${inst.name} uses label "${key}", not declared for it in the registry`);
    }
  }
  for (const m of registry.metrics) {
    if (!seen.has(m.name)) problems.push(`registry lists ${m.name}, which no source file creates (remove it or restore the metric)`);
  }
  return problems;
}

function main(): void {
  const registry = loadRegistry();
  const instruments = sourceInstruments();
  const problems = checkMetricLabels(registry, instruments);
  if (problems.length > 0) {
    console.error(`check-metric-labels: ${problems.length} problem(s):`);
    for (const p of problems) console.error(`  ${p}`);
    process.exit(1);
  }
  console.log(`check-metric-labels: OK (${instruments.length} metrics, all labels declared and allowed)`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
