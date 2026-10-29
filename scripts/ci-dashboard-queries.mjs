#!/usr/bin/env node
/**
 * Validates every PromQL query in the provisioned Grafana dashboards:
 *   1. syntax: each query parses (promtool check rules);
 *   2. names: each metric it reads is one the pipeline exports;
 *   3. labels: each selector, grouping and {{legend}} label exists on a metric the query reads, and a
 *      legend label survives the query's aggregation.
 * A typo or a wrong grouping otherwise leaves a panel silently empty or misleading.
 *
 * The catalog of exported names comes from source, translated the way the collector's Prometheus
 * exporter does it (namespace `auxel_`; unit suffix `_milliseconds`/`_seconds`/`_bytes`, `_ratio` for
 * unit "1" gauges; `_total` on counters unless already present). The rules were checked against
 * otelcol-contrib 0.114.0 on 2026-10-06, as was the fixed list below of auto-instrumented, collector
 * and Prometheus metrics.
 *
 * Usage: node scripts/ci-dashboard-queries.mjs
 * Env:   DASHBOARD_DIR (default deploy/observability/grafana/provisioning/dashboards/json)
 *        PROMTOOL (default "promtool" on PATH)
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import ts from "typescript";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const DASHBOARD_DIR = process.env.DASHBOARD_DIR || path.join(ROOT, "deploy/observability/grafana/provisioning/dashboards/json");
const PROMTOOL = process.env.PROMTOOL || "promtool";

/** Labels every series carries from scraping (and, for collector-exported series, its resource). */
const SCRAPE_LABELS = ["job", "instance", "__name__"];
const COLLECTOR_LABELS = ["exported_job", "exported_instance"];
const ANY = "*"; // label set unknown: names are still checked, labels are not

/** Observed on otelcol-contrib 0.114.0 with this repo's auto-instrumentation (2026-10-06). */
const FIXED = {
  up: [],
  auxel_target_info: ANY,
  auxel_http_server_request_duration_seconds: { histogram: ["http_request_method", "http_response_status_code", "http_route", "network_protocol_version", "url_scheme"] },
  auxel_db_client_operation_duration_seconds: { histogram: ["db_namespace", "db_operation_name", "db_system_name", "server_address", "server_port"] },
  auxel_db_client_connection_count: ["db_client_connection_pool_name", "db_client_connection_state"],
  auxel_db_client_connection_pending_requests: ["db_client_connection_pool_name"],
  ...Object.fromEntries(
    ["min", "max", "mean", "stddev", "p50", "p90", "p99"].map((q) => [`auxel_nodejs_eventloop_delay_${q}_seconds`, []]),
  ),
  auxel_nodejs_eventloop_utilization_ratio: [],
  auxel_nodejs_eventloop_time_seconds_total: ["nodejs_eventloop_state"],
  auxel_v8js_gc_duration_seconds: { histogram: ["v8js_gc_type"] },
  auxel_v8js_memory_heap_used_bytes: ["v8js_heap_space_name"],
  auxel_v8js_memory_heap_space_size_bytes: ["v8js_heap_space_name"],
  auxel_v8js_memory_heap_space_available_size_bytes: ["v8js_heap_space_name"],
  auxel_v8js_memory_heap_space_physical_size_bytes: ["v8js_heap_space_name"],
  auxel_v8js_resource_active: ["v8js_resource_type"],
  otelcol_receiver_accepted_spans: ["receiver", "transport", "service_instance_id", "service_name", "service_version"],
  otelcol_receiver_accepted_metric_points: ["receiver", "transport", "service_instance_id", "service_name", "service_version"],
  otelcol_exporter_send_failed_spans: ["exporter", "service_instance_id", "service_name", "service_version"],
  otelcol_exporter_send_failed_metric_points: ["exporter", "service_instance_id", "service_name", "service_version"],
};

// ── catalog: OpenTelemetry instruments in TypeScript source ──────────────────────────────────────

const CREATE_KIND = {
  createCounter: "counter",
  createObservableCounter: "counter",
  createHistogram: "histogram",
  createUpDownCounter: "gauge",
  createObservableUpDownCounter: "gauge",
  createGauge: "gauge",
  createObservableGauge: "gauge",
};
const UNIT_SUFFIX = { ms: "milliseconds", s: "seconds", By: "bytes" };

/**
 * The collector's name normalisation (pkg/translator/prometheus normalizeName, add_metric_suffixes on):
 * split the name into alphanumeric tokens; append the unit unless that token is already present; for
 * counters drop every "total" token and append one; "ratio" for unit "1" gauges; prefix the namespace.
 * Observed: lap.fps_sample_total → auxel_lap_fps_sample_total, outbox.poll_duration_ms (ms) →
 * auxel_outbox_poll_duration_ms_milliseconds, repro.ticks → auxel_repro_ticks_total.
 */
export function promName(name, unit, kind) {
  let tokens = name.split(/[^a-zA-Z0-9]+/).filter(Boolean);
  const unitToken = UNIT_SUFFIX[unit];
  if (unitToken && !tokens.includes(unitToken)) tokens.push(unitToken);
  if (kind === "counter") tokens = [...tokens.filter((t) => t !== "total"), "total"];
  if (unit === "1" && kind === "gauge" && !tokens.includes("ratio")) tokens.push("ratio");
  return ["auxel", ...tokens].join("_");
}

function stringProp(obj, key) {
  if (!obj || !ts.isObjectLiteralExpression(obj)) return undefined;
  for (const p of obj.properties) {
    if (ts.isPropertyAssignment(p) && p.name.getText() === key && ts.isStringLiteralLike(p.initializer)) return p.initializer.text;
  }
  return undefined;
}

function enclosingFunction(node) {
  let n = node.parent;
  while (n && !ts.isFunctionLike(n) && !ts.isSourceFile(n)) n = n.parent;
  return n;
}

/** Attribute keys an expression can produce; null when they can't be determined statically. */
function attributeKeys(expr, scope) {
  if (!expr) return new Set();
  if (ts.isParenthesizedExpression(expr) || ts.isAsExpression(expr) || ts.isNonNullExpression(expr)) return attributeKeys(expr.expression, scope);
  if (ts.isObjectLiteralExpression(expr)) {
    const keys = new Set();
    for (const p of expr.properties) {
      if (ts.isPropertyAssignment(p) || ts.isShorthandPropertyAssignment(p)) keys.add(p.name.getText().replace(/^["']|["']$/g, ""));
      else if (ts.isSpreadAssignment(p)) {
        const inner = attributeKeys(p.expression, scope);
        if (inner === null) return null;
        inner.forEach((k) => keys.add(k));
      } else return null;
    }
    return keys;
  }
  if (ts.isConditionalExpression(expr)) {
    const a = attributeKeys(expr.whenTrue, scope);
    const b = attributeKeys(expr.whenFalse, scope);
    return a && b ? new Set([...a, ...b]) : null;
  }
  if (ts.isIdentifier(expr) && scope) {
    let found = null;
    const visit = (n) => {
      if (found) return;
      if (ts.isVariableDeclaration(n) && n.name.getText() === expr.text && n.initializer) found = n.initializer;
      else ts.forEachChild(n, visit);
    };
    visit(scope);
    return found ? attributeKeys(found, scope) : null;
  }
  return null;
}

export function instrumentsFromTs(file) {
  const src = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
  const byVar = new Map(); // variable name → instrument
  const instruments = [];
  const visit = (node) => {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const method = node.expression.name.text;
      const [nameArg, opts] = node.arguments;
      if (CREATE_KIND[method] && nameArg && ts.isStringLiteralLike(nameArg)) {
        const inst = { name: nameArg.text, kind: CREATE_KIND[method], unit: stringProp(opts, "unit"), labels: new Set() };
        instruments.push(inst);
        const parent = node.parent;
        if (ts.isBinaryExpression(parent) && ts.isIdentifier(parent.left)) byVar.set(parent.left.text, inst);
        else if (ts.isVariableDeclaration(parent)) byVar.set(parent.name.getText(), inst);
        else inst.chain = node; // e.g. m.createObservableGauge(...).addCallback(cb)
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(src);
  const recordCalls = (node) => {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && ["add", "record"].includes(node.expression.name.text)) {
      let target = node.expression.expression;
      if (ts.isNonNullExpression(target)) target = target.expression;
      const inst = ts.isIdentifier(target) ? byVar.get(target.text) : undefined;
      if (inst && inst.labels) {
        const keys = attributeKeys(node.arguments[1], enclosingFunction(node));
        if (keys === null) inst.labels = null;
        else keys.forEach((k) => inst.labels.add(k));
      }
    }
    ts.forEachChild(node, recordCalls);
  };
  recordCalls(src);
  // Observable instruments report through observe(value, attrs) inside their callback.
  for (const inst of instruments.filter((i) => i.chain)) {
    const observe = (node) => {
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === "observe") {
        const keys = attributeKeys(node.arguments[1], enclosingFunction(node));
        if (keys === null) inst.labels = null;
        else if (inst.labels) keys.forEach((k) => inst.labels.add(k));
      }
      ts.forEachChild(node, observe);
    };
    observe(inst.chain.parent.parent ?? inst.chain);
  }
  return instruments;
}

// ── catalog: prometheus_client metrics in the voice worker ───────────────────────────────────────

function metricsFromPython(file) {
  const text = readFileSync(file, "utf8");
  const out = [];
  const re = /\b(Counter|Gauge|Histogram|Summary|Info)\(\s*"([a-zA-Z_:][a-zA-Z0-9_:]*)"\s*,\s*(?:"(?:[^"\\]|\\.)*"\s*)+(?:,\s*\(([^)]*)\))?/g;
  for (const m of text.matchAll(re)) {
    const labels = (m[3] ?? "").split(",").map((s) => s.trim().replace(/^["']|["']$/g, "")).filter(Boolean);
    out.push({ type: m[1], name: m[2], labels });
  }
  return out;
}

/** Directories searched for OpenTelemetry instruments (every non-test TypeScript file that creates one). */
const INSTRUMENT_DIRS = ["server", "shared", "test/synthetics/runner"];
const CREATES_INSTRUMENT = new RegExp(`\\.(${Object.keys(CREATE_KIND).join("|")})\\(`);

/**
 * Every source file that creates an instrument, relative to the repo root and sorted. Found by search so a new
 * metrics module is never left out of the catalog (4.4); test files are excluded.
 */
export function instrumentSourceFiles(root = ROOT) {
  const out = [];
  const walk = (rel) => {
    for (const entry of readdirSync(path.join(root, rel))) {
      const child = path.join(rel, entry);
      if (entry === "node_modules" || entry.startsWith(".")) continue;
      if (statSync(path.join(root, child)).isDirectory()) walk(child);
      else if (/\.tsx?$/.test(entry) && !/\.(test|spec)\.tsx?$/.test(entry) && CREATES_INSTRUMENT.test(readFileSync(path.join(root, child), "utf8"))) out.push(child);
    }
  };
  for (const dir of INSTRUMENT_DIRS) walk(dir);
  return out.sort();
}

export function buildCatalog() {
  const catalog = new Map(); // series name → Set of labels | ANY
  const put = (name, labels) => {
    if (labels === ANY || labels === null) return catalog.set(name, ANY);
    const prev = catalog.get(name);
    if (prev === ANY) return;
    catalog.set(name, new Set([...(prev ?? []), ...labels]));
  };
  const putHistogram = (base, labels) => {
    put(`${base}_bucket`, labels === ANY || labels === null ? ANY : [...labels, "le"]);
    put(`${base}_sum`, labels);
    put(`${base}_count`, labels);
  };
  const otelLabels = (labels) => (labels === null ? ANY : [...[...labels].map((l) => l.replace(/\./g, "_")), ...COLLECTOR_LABELS]);
  for (const rel of instrumentSourceFiles()) {
    for (const inst of instrumentsFromTs(path.join(ROOT, rel))) {
      const name = promName(inst.name, inst.unit, inst.kind);
      if (inst.kind === "histogram") putHistogram(name, otelLabels(inst.labels));
      else put(name, otelLabels(inst.labels));
    }
  }
  for (const m of metricsFromPython(path.join(ROOT, "voice-service/metrics.py"))) {
    if (m.type === "Histogram") putHistogram(m.name, m.labels);
    else if (m.type === "Counter") put(m.name.endsWith("_total") ? m.name : `${m.name}_total`, m.labels);
    else if (m.type === "Info") put(`${m.name}_info`, m.labels);
    else if (m.type === "Summary") { put(`${m.name}_sum`, m.labels); put(`${m.name}_count`, m.labels); }
    else put(m.name, m.labels);
  }
  for (const [name, labels] of Object.entries(FIXED)) {
    if (labels === ANY) put(name, ANY);
    else if (Array.isArray(labels)) put(name, name.startsWith("auxel_") ? [...labels, ...COLLECTOR_LABELS] : labels);
    else putHistogram(name, [...labels.histogram, ...COLLECTOR_LABELS]);
  }
  return catalog;
}

// ── PromQL analysis (enough for the shapes dashboards use; syntax itself is promtool's job) ──────

// PromQL keywords are case-insensitive (`OR` is `or`).
const KEYWORDS = new Set(["by", "without", "on", "ignoring", "group_left", "group_right", "bool", "and", "or", "unless", "offset", "atan2", "inf", "nan"]);
const isKeyword = (tok) => KEYWORDS.has(tok.toLowerCase());
const AGGREGATIONS = new Set(["sum", "min", "max", "avg", "count", "group", "stddev", "stdvar", "topk", "bottomk", "quantile", "count_values", "limitk", "limit_ratio"]);
const GRAFANA_MACROS = [["$__rate_interval", "5m"], ["$__interval", "1m"], ["$__range", "1h"]];

export function substituteMacros(expr) {
  return GRAFANA_MACROS.reduce((e, [macro, value]) => e.split(macro).join(value), expr);
}

export function analyse(expr) {
  const metrics = new Set();
  const nameRegexes = [];
  const selectorLabels = new Set();
  const groupings = []; // { clause, labels }
  // label matcher blocks, with or without a leading metric name
  let rest = expr.replace(/([a-zA-Z_:][a-zA-Z0-9_:]*)?\s*\{([^}]*)\}/g, (_, name, body) => {
    if (name && !isKeyword(name)) metrics.add(name);
    for (const m of body.matchAll(/([a-zA-Z_][a-zA-Z0-9_]*)\s*(=~|!~|!=|=)\s*"((?:[^"\\]|\\.)*)"/g)) {
      if (m[1] === "__name__" && (m[2] === "=~" || m[2] === "=")) nameRegexes.push(m[2] === "=" ? `^${m[3]}$` : `^(?:${m[3]})$`);
      else selectorLabels.add(m[1]);
    }
    return " __sel__ ";
  });
  rest = rest.replace(/"(?:[^"\\]|\\.)*"/g, '""');
  rest = rest.replace(/\b(by|without|on|ignoring|group_left|group_right)\s*\(([^)]*)\)/gi, (_, clause, body) => {
    groupings.push({ clause: clause.toLowerCase(), labels: body.split(",").map((s) => s.trim()).filter(Boolean) });
    return " ";
  });
  rest = rest.replace(/\[[^\]]*\]/g, " ").replace(/\boffset\s+\S+/gi, " ");
  const aggregated = [...rest.matchAll(/\b([a-zA-Z_]+)\s*\(/g)].some((m) => AGGREGATIONS.has(m[1].toLowerCase()));
  for (const m of rest.matchAll(/\b([a-zA-Z_:][a-zA-Z0-9_:]*)\b(\s*\()?/g)) {
    const [, tok, call] = m;
    if (call || isKeyword(tok) || tok === "__sel__" || /^\d/.test(tok) || /^(e|E)$/.test(tok)) continue;
    metrics.add(tok);
  }
  return { metrics, nameRegexes, selectorLabels, groupings, aggregated };
}

function labelsOf(catalog, names) {
  const labels = new Set(SCRAPE_LABELS);
  let any = false;
  for (const n of names) {
    const l = catalog.get(n);
    if (l === ANY) any = true;
    else l?.forEach((x) => labels.add(x));
  }
  return { labels, any };
}

export function checkQuery(catalog, expr, legend) {
  const problems = [];
  const a = analyse(substituteMacros(expr));
  const known = [...a.metrics].filter((n) => catalog.has(n));
  for (const n of a.metrics) if (!catalog.has(n)) problems.push(`unknown metric ${n}`);
  for (const re of a.nameRegexes) {
    const rx = new RegExp(re);
    const matched = [...catalog.keys()].filter((n) => rx.test(n));
    if (matched.length === 0) problems.push(`__name__ matcher ${re} matches no exported metric`);
    known.push(...matched);
  }
  const { labels, any } = labelsOf(catalog, known);
  if (!any) {
    for (const l of a.selectorLabels) if (!labels.has(l)) problems.push(`label ${l} in a selector is not on ${known.join(", ") || "any metric read"}`);
    for (const g of a.groupings) for (const l of g.labels) if (!labels.has(l)) problems.push(`label ${l} in ${g.clause}(...) is not on ${known.join(", ") || "any metric read"}`);
  }
  for (const m of (legend ?? "").matchAll(/\{\{\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\}\}/g)) {
    const l = m[1];
    if (!any && !labels.has(l)) { problems.push(`legend {{${l}}} is not a label of ${known.join(", ")}`); continue; }
    const kept = a.groupings.filter((g) => g.clause === "by").flatMap((g) => g.labels);
    const usesWithout = a.groupings.some((g) => g.clause === "without");
    if (a.aggregated && !usesWithout && !kept.includes(l)) problems.push(`legend {{${l}}} is aggregated away (not in any by(...) list)`);
  }
  return problems;
}

// ── run ──────────────────────────────────────────────────────────────────────────────────────────

function dashboardQueries(dir) {
  const out = [];
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".json")).sort()) {
    const d = JSON.parse(readFileSync(path.join(dir, file), "utf8"));
    const walk = (panels) => {
      for (const p of panels ?? []) {
        for (const t of p.targets ?? []) if (t.expr) out.push({ file, panel: p.title, expr: t.expr, legend: t.legendFormat });
        walk(p.panels);
      }
    };
    walk(d.panels);
  }
  return out;
}

function promtoolSyntax(queries) {
  const dir = mkdtempSync(path.join(tmpdir(), "dashboard-queries-"));
  try {
    const rules = queries.map((q, i) => `      - record: dashboard_query_${i}\n        expr: ${JSON.stringify(substituteMacros(q.expr))}`);
    const file = path.join(dir, "queries.yml");
    writeFileSync(file, `groups:\n  - name: dashboard_queries\n    rules:\n${rules.join("\n")}\n`);
    execFileSync(PROMTOOL, ["check", "rules", file], { stdio: "pipe" });
    return [];
  } catch (err) {
    const out = `${err.stdout ?? ""}${err.stderr ?? ""}`.trim() || String(err.message);
    return out.split("\n").filter((l) => /error|FAILED|parse/i.test(l));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function main() {
  const catalog = buildCatalog();
  const queries = dashboardQueries(DASHBOARD_DIR);
  const failures = [];
  for (const q of queries) for (const p of checkQuery(catalog, q.expr, q.legend)) failures.push(`${q.file} › ${q.panel}: ${p}\n    ${q.expr}`);
  const syntax = promtoolSyntax(queries);
  failures.push(...syntax.map((l) => `syntax: ${l}`));
  const files = new Set(queries.map((q) => q.file)).size;
  if (failures.length > 0) {
    console.error(`ci-dashboard-queries: ${failures.length} problem(s) in ${queries.length} queries across ${files} dashboards:`);
    failures.forEach((f) => console.error(`  ${f}`));
    process.exit(1);
  }
  console.log(`ci-dashboard-queries: OK (${queries.length} queries across ${files} dashboards; ${catalog.size} exported series names known)`);
}

if (path.resolve(process.argv[1] ?? "") === path.resolve(new URL(import.meta.url).pathname)) main();
