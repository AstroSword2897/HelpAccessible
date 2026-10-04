#!/usr/bin/env node
// Edge boundary (AUDIT-2 AUX-AUD-01 / AUX-AUD-08). Invariant: every reverse_proxy upstream in an edge
// Caddyfile is an explicitly approved monolith endpoint (deploy/caddy/edge-upstreams.json), or an
// approved host-scoped exception reached only on its host. Anything else fails — including services
// that do not exist yet — so adding an internal service can never silently create an edge bypass.
//
//   node scripts/edge-boundary.mjs check [Caddyfile ...]   static: parse with `caddy adapt`, classify
//   node scripts/edge-boundary.mjs probe [Caddyfile ...]   runtime: run the real caddy on the adapted
//        config with every upstream replaced by a marker server, send the probe requests, and assert
//        each landed on the monolith with its path unchanged and no service token added by the edge.
//
// Default files: deploy/caddy/Caddyfile*. Env: CADDY (binary), EDGE_ALLOWLIST (allowlist path),
// EDGE_PROBE_PORT (default 18090).
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CADDY = process.env.CADDY || "caddy";
const allow = JSON.parse(fs.readFileSync(process.env.EDGE_ALLOWLIST || path.join(ROOT, "deploy/caddy/edge-upstreams.json"), "utf8"));
const [mode, ...args] = process.argv.slice(2);
const files = args.length
  ? args
  : fs.readdirSync(path.join(ROOT, "deploy/caddy")).filter((f) => f.startsWith("Caddyfile")).map((f) => path.join(ROOT, "deploy/caddy", f));

function adapt(file) {
  const r = spawnSync(CADDY, ["adapt", "--config", file, "--adapter", "caddyfile"], { encoding: "utf8" });
  if (r.error) throw new Error(`cannot run caddy (${CADDY}): ${r.error.message}`);
  if (r.status !== 0) throw new Error(`${file} does not adapt: ${r.stderr.trim().split("\n").pop()}`);
  return JSON.parse(r.stdout);
}

/** Every reverse_proxy with the hosts that can reach it (null = any host). */
function collect(cfg) {
  const found = [];
  const problems = [];
  const hostsOf = (route) => {
    const sets = (route.match || []).filter((m) => Array.isArray(m.host));
    return sets.length ? [...new Set(sets.flatMap((m) => m.host))] : null;
  };
  const walk = (routes, inherited) => {
    for (const route of routes || []) {
      const own = hostsOf(route);
      const hosts = own && inherited ? own.filter((h) => inherited.includes(h)) : own || inherited;
      for (const h of route.handle || []) {
        if (h.handler === "subroute") walk(h.routes, hosts);
        if (h.handler === "reverse_proxy") {
          if (h.dynamic_upstreams || !(h.upstreams || []).length) problems.push("reverse_proxy with dynamic or no static upstreams (cannot be verified)");
          for (const u of h.upstreams || []) found.push({ dial: String(u.dial), hosts, upstream: u });
        }
      }
    }
  };
  for (const srv of Object.values(cfg.apps?.http?.servers || {})) {
    walk(srv.routes, null);
    walk(srv.errors?.routes, null);
  }
  return { found, problems };
}

function classify({ dial, hosts }) {
  if (allow.monolith.includes(dial)) return { ok: true, kind: "monolith" };
  const ex = allow.exceptions.find((e) => e.dial === dial);
  if (ex && hosts && hosts.length && hosts.every((h) => ex.hosts.includes(h))) return { ok: true, kind: "exception" };
  if (ex) return { ok: false, why: `${dial} is only approved for host(s) ${ex.hosts.join(", ")}, but is reachable via ${hosts ? hosts.join(", ") : "any host"}` };
  return { ok: false, why: `${dial} is not an approved edge upstream (only the monolith: ${allow.monolith.join(", ")})` };
}

function check() {
  let failed = false;
  for (const f of files) {
    let cfg;
    try {
      cfg = adapt(f);
    } catch (e) {
      console.error(`edge-boundary: FAIL ${e.message}`);
      failed = true;
      continue;
    }
    const { found, problems } = collect(cfg);
    const bad = found.map((u) => ({ u, c: classify(u) })).filter((x) => !x.c.ok);
    for (const p of problems) console.error(`edge-boundary: FAIL ${path.basename(f)}: ${p}`);
    for (const { c } of bad) console.error(`edge-boundary: FAIL ${path.basename(f)}: ${c.why}`);
    if (bad.length || problems.length) failed = true;
    else console.log(`edge-boundary: OK ${path.basename(f)} (${found.length} upstream(s), all approved)`);
  }
  process.exit(failed ? 1 : 0);
}

const request = (port, host, method, p) =>
  new Promise((resolve) => {
    const req = http.request({ host: "127.0.0.1", port, method, path: p, headers: { Host: host, "x-edge-probe": "1" } }, (res) => {
      let body = "";
      res.on("data", (d) => (body += d));
      res.on("end", () => resolve({ status: res.statusCode, body }));
    });
    req.on("error", (e) => resolve({ status: 0, body: e.message }));
    req.end(method === "POST" ? "{}" : undefined);
  });

async function probeFile(file, edgePort) {
  const cfg = adapt(file);
  const { found } = collect(cfg);
  const dials = [...new Set(found.map((u) => u.dial))];
  const markers = [];
  let next = edgePort + 100;
  const portOf = new Map();
  for (const dial of dials) {
    const port = next++;
    portOf.set(dial, port);
    const approved = allow.monolith.includes(dial) ? "monolith" : allow.exceptions.some((e) => e.dial === dial) ? "exception" : "NOT-ALLOWED";
    const srv = http.createServer((req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ marker: true, dial, approved, url: req.url, serviceToken: Boolean(req.headers["x-auxel-service-token"]) }));
    });
    await new Promise((r) => srv.listen(port, "127.0.0.1", r));
    markers.push(srv);
  }
  for (const u of found) u.upstream.dial = `127.0.0.1:${portOf.get(u.dial)}`;
  delete cfg.apps.tls;
  cfg.admin = { disabled: true };
  for (const srv of Object.values(cfg.apps.http.servers)) {
    srv.listen = [`:${edgePort}`];
    srv.automatic_https = { disable: true };
    delete srv.tls_connection_policies;
  }
  const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "edge-probe-")), "caddy.json");
  fs.writeFileSync(tmp, JSON.stringify(cfg));
  const caddy = spawn(CADDY, ["run", "--config", tmp], { stdio: ["ignore", "ignore", "pipe"] });
  let caddyErr = "";
  caddy.stderr.on("data", (d) => (caddyErr += d));
  const failures = [];
  try {
    let up = false;
    for (let i = 0; i < 100 && !up; i++) {
      up = (await request(edgePort, "localhost", "GET", "/")).status !== 0;
      if (!up) await new Promise((r) => setTimeout(r, 100));
    }
    if (!up) throw new Error(`caddy did not start: ${caddyErr.trim().split("\n").pop()}`);

    const expectLanding = async (host, method, p, okKinds) => {
      const r = await request(edgePort, host, method, p);
      let m = null;
      try {
        m = JSON.parse(r.body);
      } catch {}
      const label = `${host} ${method} ${p}`;
      if (!m?.marker) return failures.push(`${label} -> HTTP ${r.status}, not answered by an approved upstream`);
      if (!okKinds.includes(m.approved)) return failures.push(`${label} -> reached ${m.dial} (${m.approved})`);
      if (m.url !== p) return failures.push(`${label} -> upstream saw ${m.url} (path rewritten)`);
      if (m.serviceToken) return failures.push(`${label} -> edge added X-Auxel-Service-Token`);
      console.log(`edge-probe: ok   ${label} -> ${m.dial} (${m.approved})`);
    };
    for (const host of allow.probe.appHosts) for (const [method, p] of allow.probe.paths) await expectLanding(host, method, p, ["monolith"]);
    for (const ex of allow.exceptions) {
      for (const host of ex.hosts) {
        if (found.some((u) => u.dial === ex.dial && u.hosts?.includes(host))) await expectLanding(host, "GET", "/", ["exception"]);
      }
    }
  } finally {
    caddy.kill();
    await new Promise((r) => caddy.once("exit", r));
    for (const m of markers) m.close();
    fs.rmSync(path.dirname(tmp), { recursive: true, force: true });
  }
  return failures;
}

async function probe() {
  const edgePort = Number(process.env.EDGE_PROBE_PORT || 18090);
  let failed = false;
  for (const f of files) {
    let failures;
    try {
      failures = await probeFile(f, edgePort);
    } catch (e) {
      failures = [e.message];
    }
    for (const x of failures) console.error(`edge-probe: FAIL ${path.basename(f)}: ${x}`);
    if (failures.length) failed = true;
    else console.log(`edge-probe: OK ${path.basename(f)}`);
  }
  process.exit(failed ? 1 : 0);
}

if (mode === "check") check();
else if (mode === "probe") await probe();
else {
  console.error("usage: node scripts/edge-boundary.mjs check|probe [Caddyfile ...]");
  process.exit(2);
}
