/**
 * 3.8 (V1 plan Part 3): fails on any outbound destination an environment did not expect.
 *
 * Observed destinations come from the client spans the app already exports (`server.address`, or the older
 * `net.peer.name`): HTTP calls, Postgres and Redis. Expected destinations are the hosts of the environment's
 * configured service URLs (deploy/egress-allowlist.json `fromEnv`) plus `hosts`; `deny` entries are unexpected
 * even when configured. Loopback is not egress.
 *
 * Missing data is never read as healthy: no observed destination at all exits 2.
 *
 * Usage:
 *   npx tsx scripts/egress-check.ts --tempo https://tempo.staging.internal [--since-hours 24]
 *   npx tsx scripts/egress-check.ts --observed observed-hosts.json        (a JSON array of host names)
 * The expected hosts are read from the current environment (run it with the target environment's settings).
 * Exit: 0 all expected; 1 unexpected destinations; 2 no observations or a configuration error.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export type DenyRule = { host: string; why: string };
export type Allowlist = { fromEnv: string[]; hosts: string[]; deny: DenyRule[] };
export type EgressReport = { unexpected: { host: string; why: string }[]; expected: string[]; observed: string[] };

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const ALLOWLIST_PATH = path.join(ROOT, "deploy/egress-allowlist.json");
const ADDRESS_KEYS = new Set(["server.address", "net.peer.name"]);
const LOOPBACK = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);
const TEMPO_QUERY = "{ kind = client } | select(span.server.address, span.net.peer.name)";
const TEMPO_LIMIT = 1000;

export function loadAllowlist(file = ALLOWLIST_PATH): Allowlist {
  return JSON.parse(readFileSync(file, "utf8")) as Allowlist;
}

function normalise(host: string): string {
  return host.trim().toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
}

/** The host of a URL-like value, or the value itself when it is a bare host (SMTP_HOST). */
export function hostOf(value: string): string | null {
  const v = value.trim();
  if (!v) return null;
  try {
    return normalise(new URL(v.includes("://") ? v : `tcp://${v}`).hostname);
  } catch {
    return null;
  }
}

/** Hosts the environment is configured to call, from `fromEnv` and `hosts`. */
export function expectedHosts(allowlist: Allowlist, env: NodeJS.ProcessEnv): string[] {
  const hosts = new Set(allowlist.hosts.map(normalise));
  for (const name of allowlist.fromEnv) {
    const value = env[name];
    const host = value ? hostOf(value) : null;
    if (host) hosts.add(host);
  }
  return [...hosts].sort();
}

function matches(host: string, rule: string): boolean {
  const r = normalise(rule);
  return r.startsWith(".") ? host.endsWith(r) : host === r;
}

export function evaluateEgress(allowlist: Allowlist, expected: readonly string[], observed: readonly string[]): EgressReport {
  const seen = [...new Set(observed.map(normalise).filter((h) => h && !LOOPBACK.has(h)))].sort();
  const unexpected: EgressReport["unexpected"] = [];
  for (const host of seen) {
    const denied = allowlist.deny.find((d) => matches(host, d.host));
    if (denied) unexpected.push({ host, why: `denied: ${denied.why}` });
    else if (!expected.some((e) => matches(host, e))) unexpected.push({ host, why: "not configured for this environment" });
  }
  return { unexpected, expected: [...expected], observed: seen };
}

/** Every `server.address` / `net.peer.name` value anywhere in a Tempo search answer. */
export function addressesFromTempo(answer: unknown): string[] {
  const out: string[] = [];
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node || typeof node !== "object") return;
    const rec = node as Record<string, unknown>;
    if (typeof rec.key === "string" && ADDRESS_KEYS.has(rec.key)) {
      const value = rec.value as { stringValue?: unknown } | undefined;
      if (typeof value?.stringValue === "string") out.push(value.stringValue);
    }
    Object.values(rec).forEach(walk);
  };
  walk(answer);
  return out;
}

export async function observedFromTempo(baseUrl: string, sinceHours: number, now = Date.now()): Promise<string[]> {
  const url = new URL("/api/search", baseUrl);
  url.searchParams.set("q", TEMPO_QUERY);
  url.searchParams.set("start", String(Math.floor(now / 1000 - sinceHours * 3600)));
  url.searchParams.set("end", String(Math.floor(now / 1000)));
  url.searchParams.set("limit", String(TEMPO_LIMIT));
  url.searchParams.set("spss", String(TEMPO_LIMIT));
  const res = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`Tempo answered ${res.status} to the search`);
  return addressesFromTempo(await res.json());
}

function arg(argv: readonly string[], name: string): string | undefined {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}

export async function run(argv: readonly string[], env: NodeJS.ProcessEnv): Promise<{ code: number; lines: string[] }> {
  const allowlist = loadAllowlist();
  const tempo = arg(argv, "--tempo");
  const file = arg(argv, "--observed");
  if (!tempo && !file) return { code: 2, lines: ["egress-check: give --tempo <url> or --observed <file>"] };
  let observed: string[];
  try {
    observed = file ? (JSON.parse(readFileSync(file, "utf8")) as string[]) : await observedFromTempo(tempo!, Number(arg(argv, "--since-hours") ?? 24));
  } catch (err) {
    return { code: 2, lines: [`egress-check: could not read the observations: ${err instanceof Error ? err.message : String(err)}`] };
  }
  const report = evaluateEgress(allowlist, expectedHosts(allowlist, env), observed);
  if (report.observed.length === 0) {
    return { code: 2, lines: ["egress-check: no outbound destination observed; that is missing data, not a pass"] };
  }
  if (report.unexpected.length > 0) {
    return {
      code: 1,
      lines: [`egress-check: ${report.unexpected.length} unexpected destination(s):`, ...report.unexpected.map((u) => `  ${u.host}: ${u.why}`)],
    };
  }
  return { code: 0, lines: [`egress-check: OK (${report.observed.length} destination(s), all expected: ${report.observed.join(", ")})`] };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  run(process.argv.slice(2), process.env).then(({ code, lines }) => {
    for (const line of lines) (code === 0 ? console.log : console.error)(line);
    process.exit(code);
  });
}
