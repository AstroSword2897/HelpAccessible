/** @vitest-environment node */
/**
 * 3.8: the egress check passes only when every observed destination is configured for the environment, fails on
 * an unconfigured or denied host (OpenAI, a source site), and treats no observations as missing data.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { http, HttpResponse } from "msw";
import { afterEach, describe, expect, it } from "vitest";
import { server as mswServer } from "../test/setup";
import { addressesFromTempo, evaluateEgress, expectedHosts, hostOf, loadAllowlist, run } from "./egress-check";

const allowlist = loadAllowlist();
const ENV = {
  DATABASE_URL: "postgresql://app:secret@db.staging.internal:5432/auxel?sslmode=verify-full",
  REDIS_URL: "rediss://redis.staging.internal:6380",
  VOICE_TTS_SERVICE_URL: "https://voice.staging.internal",
  SMTP_HOST: "smtp.mailprovider.example",
};
let dir: string | undefined;
afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = undefined;
});

function observedFile(hosts: string[]): string {
  dir = mkdtempSync(path.join(tmpdir(), "egress-"));
  const file = path.join(dir, "observed.json");
  writeFileSync(file, JSON.stringify(hosts));
  return file;
}

describe("egress check (3.8)", () => {
  it("derives expected hosts from the configured URLs and bare hosts, without credentials", () => {
    expect(expectedHosts(allowlist, ENV)).toEqual(["db.staging.internal", "redis.staging.internal", "smtp.mailprovider.example", "voice.staging.internal"]);
    expect(hostOf("postgresql://u:p@[::1]:5432/x")).toBe("::1");
    expect(hostOf("not a url ://")).toBeNull();
  });

  it("passes when every observed destination is configured (loopback is not egress)", async () => {
    const res = await run(["--observed", observedFile(["db.staging.internal", "redis.staging.internal", "127.0.0.1", "Voice.Staging.Internal."])], ENV);
    expect(res.code).toBe(0);
    expect(res.lines[0]).toBe("egress-check: OK (3 destination(s), all expected: db.staging.internal, redis.staging.internal, voice.staging.internal)");
  });

  it("fails on an unconfigured host and names it", async () => {
    const res = await run(["--observed", observedFile(["db.staging.internal", "collector.thirdparty.example"])], ENV);
    expect(res.code).toBe(1);
    expect(res.lines).toContain("  collector.thirdparty.example: not configured for this environment");
  });

  it("fails on OpenAI even when someone configured it, with the reason", () => {
    const report = evaluateEgress(allowlist, ["api.openai.com"], ["api.openai.com"]);
    expect(report.unexpected).toEqual([{ host: "api.openai.com", why: "denied: assessment AI analysis is off in V1 (A-8, VERIFY-4): child free text must not reach OpenAI" }]);
  });

  it("fails on a source site: RAG never fetches at runtime", () => {
    expect(evaluateEgress(allowlist, [], ["www.autismspeaks.org"]).unexpected[0]?.why).toMatch(/^denied: RAG ingestion is offline/);
  });

  it("reads no observations as missing data (exit 2), never as a pass", async () => {
    expect((await run(["--observed", observedFile(["localhost"])], ENV)).code).toBe(2);
    expect((await run([], ENV)).code).toBe(2);
  });

  it("collects server.address and net.peer.name from a Tempo search answer", async () => {
    const answer = {
      traces: [
        { spanSets: [{ spans: [{ attributes: [{ key: "server.address", value: { stringValue: "db.staging.internal" } }] }] }] },
        { spanSets: [{ spans: [{ attributes: [{ key: "net.peer.name", value: { stringValue: "api.openai.com" } }, { key: "http.route", value: { stringValue: "/x" } }] }] }] },
      ],
    };
    expect(addressesFromTempo(answer)).toEqual(["db.staging.internal", "api.openai.com"]);
    mswServer.use(http.get("https://tempo.staging.internal/api/search", () => HttpResponse.json(answer)));
    const res = await run(["--tempo", "https://tempo.staging.internal"], ENV);
    expect(res.code).toBe(1);
    expect(res.lines[1]).toMatch(/^  api\.openai\.com: denied/);
  });

  it("reports an unreachable Tempo as exit 2", async () => {
    mswServer.use(http.get("https://tempo.staging.internal/api/search", () => new HttpResponse(null, { status: 503 })));
    const res = await run(["--tempo", "https://tempo.staging.internal"], ENV);
    expect(res).toEqual({ code: 2, lines: ["egress-check: could not read the observations: Tempo answered 503 to the search"] });
  });
});
