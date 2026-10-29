/** @vitest-environment node */
/**
 * SYN-2 (plan 1.3b): the code reader finds the newest code sent to the right address after the request, through a real
 * SMTP exchange (nodemailer, as the app sends it, into the local catcher); and with no source it reports BLOCKED.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import nodemailer from "nodemailer";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { startSmtpSink, type SmtpSink } from "../support/smtpSink";
import { extractOtp, otpSourceFromEnv, readOtp } from "./readOtp";

let sink: SmtpSink;
let dir: string;

beforeEach(async () => {
  dir = mkdtempSync(path.join(tmpdir(), "otp-sink-"));
  sink = await startSmtpSink({ dir });
});
afterEach(async () => {
  await sink.close();
  rmSync(dir, { recursive: true, force: true });
});

async function send(to: string, code: string): Promise<void> {
  const transport = nodemailer.createTransport({ host: "127.0.0.1", port: sink.port, secure: false, ignoreTLS: true });
  await transport.sendMail({
    from: "AuXel <no-reply@auxel.test>",
    to,
    subject: "Your AuXel verification code",
    text: `Your verification code is ${code}. It expires in 15 minutes. ${"A long line to force quoted-printable soft breaks. ".repeat(3)}`,
    html: `<p>Your verification code is <strong>${code}</strong>.</p>`,
  });
  transport.close();
}

describe("verification-code reader (1.3b)", () => {
  it("reads the newest code sent to the address after the request, through SMTP", async () => {
    const since = new Date(Date.now() - 1000);
    await send("su-002@synthetic.auxel.test", "111111");
    await send("su-005@synthetic.auxel.test", "999999");
    await new Promise((r) => setTimeout(r, 20));
    await send("su-002@synthetic.auxel.test", "222222");

    const code = await readOtp({ to: "SU-002@synthetic.auxel.test", since, timeoutMs: 3000, source: { kind: "smtp-sink", dir } });

    expect(code).toBe("222222");
  });

  it("ignores codes sent before the request and gives up at the deadline", async () => {
    await send("su-002@synthetic.auxel.test", "333333");
    const since = new Date(Date.now() + 60_000);
    await expect(readOtp({ to: "su-002@synthetic.auxel.test", since, timeoutMs: 600, source: { kind: "smtp-sink", dir } })).rejects.toThrow(
      "no verification code for su-002@synthetic.auxel.test within 600 ms",
    );
  });

  it("reports BLOCKED (UNTESTABLE) with no source configured", async () => {
    await expect(readOtp({ to: "a@b.test", since: new Date(), timeoutMs: 100, source: { kind: "none" } })).rejects.toThrow(/^UNTESTABLE: no verification-code source/);
    await expect(readOtp({ to: "a@b.test", since: new Date(), timeoutMs: 100, source: { kind: "test-inbox" } })).rejects.toThrow(/^UNTESTABLE: the test inbox needs/);
  });

  it("parses the source setting and the code out of quoted-printable text", () => {
    expect(otpSourceFromEnv(undefined)).toEqual({ kind: "none" });
    expect(otpSourceFromEnv("test-inbox")).toEqual({ kind: "test-inbox" });
    expect(otpSourceFromEnv("smtp-sink:/tmp/x")).toEqual({ kind: "smtp-sink", dir: "/tmp/x" });
    expect(() => otpSourceFromEnv("smtp-sink:")).toThrow();
    expect(extractOtp("Your code is 12=\r\n3456 today")).toBe("123456");
    expect(extractOtp("no code here 12345")).toBeNull();
  });
});
