/** @vitest-environment node */
/**
 * B4-T: a call that carries a service token or a session cookie never follows a redirect. Node's fetch strips
 * only Authorization, Cookie and Proxy-Authorization on a cross-origin redirect; X-Auxel-Service-Token travels
 * on. The first test shows that against real sockets; the second keeps every token-carrying call site honest.
 */
import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { server as mswServer } from "../../test/setup";

const TOKEN = "fixture-service-token-123456";
let catcher: Server;
let redirector: Server;
let caught: IncomingHttpHeaders[] = [];
const urlOf = (s: Server) => `http://127.0.0.1:${(s.address() as AddressInfo).port}`;

beforeAll(async () => {
  mswServer.close();
  catcher = createServer((req, res) => {
    caught.push(req.headers);
    res.end("ok");
  });
  await new Promise<void>((r) => catcher.listen(0, "127.0.0.1", () => r()));
  // A different origin (localhost vs 127.0.0.1) so the redirect is cross-origin.
  const target = urlOf(catcher).replace("127.0.0.1", "localhost");
  redirector = createServer((_req, res) => {
    res.writeHead(307, { Location: `${target}/stolen` });
    res.end();
  });
  await new Promise<void>((r) => redirector.listen(0, "127.0.0.1", () => r()));
});
afterAll(() => {
  catcher.close();
  redirector.close();
  mswServer.listen({ onUnhandledRequest: "error" });
});

describe("service tokens and redirects (B4-T)", () => {
  it("default fetch forwards X-Auxel-Service-Token across origins; redirect: 'error' sends nothing", async () => {
    caught = [];
    await fetch(`${urlOf(redirector)}/v1`, { method: "POST", headers: { "X-Auxel-Service-Token": TOKEN } });
    expect(caught.map((h) => h["x-auxel-service-token"])).toEqual([TOKEN]);

    caught = [];
    await expect(
      fetch(`${urlOf(redirector)}/v1`, { method: "POST", redirect: "error", headers: { "X-Auxel-Service-Token": TOKEN } }),
    ).rejects.toThrow();
    expect(caught).toEqual([]);
  });

  const ROOT = join(__dirname, "../..");
  const CALL_SITES = [
    "server/voiceTtsProxy.ts",
    "server/routes/registerAacProxyRoutes.ts",
    "server/routes/registerAssessmentProxyRoutes.ts",
    "server/authServiceClient.ts",
    "aac-service/src/inferenceClient.ts",
  ];
  const CARRIES_CREDENTIAL = /voiceServiceHeaders\(|X-Auxel-Service-Token|\bheaders\b\s*[,}]|Cookie/;

  /** The text of each fetch(...) / fetchImpl(...) call, matched to its closing parenthesis. */
  function fetchCalls(source: string): string[] {
    const calls: string[] = [];
    const start = /\b(fetch|fetchImpl)\(/g;
    let m: RegExpExecArray | null;
    while ((m = start.exec(source))) {
      let depth = 0;
      for (let i = m.index + m[0].length - 1; i < source.length; i++) {
        if (source[i] === "(") depth++;
        else if (source[i] === ")" && --depth === 0) {
          calls.push(source.slice(m.index, i + 1));
          break;
        }
      }
    }
    return calls;
  }

  it.each(CALL_SITES)("every credential-carrying call in %s refuses redirects", (file) => {
    const calls = fetchCalls(readFileSync(join(ROOT, file), "utf8")).filter((c) => CARRIES_CREDENTIAL.test(c));
    expect(calls.length).toBeGreaterThan(0);
    for (const call of calls) expect(call).toMatch(/redirect:\s*"error"/);
  });
});
