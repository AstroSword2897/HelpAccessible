/**
 * SYN-2 (plan 1.3b): reads the newest verification code sent to an address after a given time.
 *
 * Sources (SYNTHETICS_OTP_SOURCE):
 * - `smtp-sink:<dir>`: messages written by test/synthetics/support/smtpSink.ts (local runs and CI);
 * - `test-inbox`: the app's /api/email/test-inbox (non-production only), read with the given session headers.
 * With no source, or a test inbox that is absent (production) or not configured, the journey is BLOCKED: it throws
 * `UNTESTABLE: ...`, which the runner reports as BLOCKED, never as PASS.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import type { APIRequestContext } from "@playwright/test";

export type OtpSource = { kind: "smtp-sink"; dir: string } | { kind: "test-inbox" } | { kind: "none" };

const POLL_MS = 500;
const CODE_RE = /\b(\d{6})\b/;

export function otpSourceFromEnv(value = process.env.SYNTHETICS_OTP_SOURCE): OtpSource {
  const v = value?.trim();
  if (!v) return { kind: "none" };
  if (v === "test-inbox") return { kind: "test-inbox" };
  if (v.startsWith("smtp-sink:") && v.length > "smtp-sink:".length) return { kind: "smtp-sink", dir: v.slice("smtp-sink:".length) };
  throw new Error(`SYNTHETICS_OTP_SOURCE must be "test-inbox" or "smtp-sink:<dir>", got "${v}"`);
}

/** Undoes quoted-printable soft line breaks and escapes (nodemailer encodes text parts that way). */
export function decodeQuotedPrintable(text: string): string {
  return text.replace(/=\r?\n/g, "").replace(/=([0-9A-F]{2})/gi, (_m, hex: string) => String.fromCharCode(parseInt(hex, 16)));
}

/** The six-digit code in a message body, or null. */
export function extractOtp(body: string): string | null {
  return CODE_RE.exec(decodeQuotedPrintable(body))?.[1] ?? null;
}

function untestable(reason: string): never {
  throw new Error(`UNTESTABLE: ${reason}`);
}

/** The newest code in the sink addressed to `to`, written at or after `since`. */
export function otpFromSink(dir: string, to: string, since: Date): string | null {
  let entries: string[];
  try {
    entries = readdirSync(dir).filter((f) => f.endsWith(".eml"));
  } catch {
    return null;
  }
  const rcpt = `X-Sink-Rcpt: ${to.toLowerCase()}`;
  const candidates = entries
    .map((f) => path.join(dir, f))
    .filter((f) => statSync(f).mtimeMs >= since.getTime())
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  for (const file of candidates) {
    const text = readFileSync(file, "utf8");
    if (!text.split("\r\n").includes(rcpt)) continue;
    const code = extractOtp(text.slice(text.indexOf("\r\n\r\n") + 4));
    if (code) return code;
  }
  return null;
}

type InboxMessage = { id: number; to?: string[] | string; recipients?: string[]; receivedAt?: string; createdAt?: string };

async function otpFromTestInbox(request: APIRequestContext, baseUrl: string, headers: Record<string, string>, to: string, since: Date): Promise<string | null> {
  const list = await request.get(`${baseUrl}/api/email/test-inbox?limit=25`, { headers });
  if (list.status() === 404) untestable("the test inbox does not exist in this environment (production)");
  if (!list.ok()) untestable(`the test inbox answered ${list.status()}`);
  const body = (await list.json()) as { providerConfigured?: boolean; messages?: InboxMessage[] };
  if (body.providerConfigured === false) untestable("the test inbox has no mail provider configured");
  for (const m of body.messages ?? []) {
    const recipients = [m.to, m.recipients].flat().filter((r): r is string => typeof r === "string").map((r) => r.toLowerCase());
    const at = new Date(m.receivedAt ?? m.createdAt ?? 0);
    if (!recipients.includes(to.toLowerCase()) || at < since) continue;
    const detail = await request.get(`${baseUrl}/api/email/test-inbox/${m.id}`, { headers });
    if (!detail.ok()) continue;
    const code = extractOtp(JSON.stringify(await detail.json()));
    if (code) return code;
  }
  return null;
}

export async function readOtp(opts: {
  to: string;
  since: Date;
  timeoutMs: number;
  source?: OtpSource;
  inbox?: { request: APIRequestContext; baseUrl: string; headers: Record<string, string> };
}): Promise<string> {
  const source = opts.source ?? otpSourceFromEnv();
  if (source.kind === "none") untestable("no verification-code source (set SYNTHETICS_OTP_SOURCE)");
  if (source.kind === "test-inbox" && !opts.inbox) untestable("the test inbox needs a signed-in request context");
  const deadline = Date.now() + opts.timeoutMs;
  while (Date.now() < deadline) {
    const code =
      source.kind === "smtp-sink"
        ? otpFromSink(source.dir, opts.to, opts.since)
        : await otpFromTestInbox(opts.inbox!.request, opts.inbox!.baseUrl, opts.inbox!.headers, opts.to, opts.since);
    if (code) return code;
    await new Promise((r) => setTimeout(r, POLL_MS));
  }
  throw new Error(`no verification code for ${opts.to} within ${opts.timeoutMs} ms`);
}
