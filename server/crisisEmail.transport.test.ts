/** @vitest-environment node */
/**
 * E2E-007 (Workstream B): crisis alerts and therapist invites went only through Mailgun, so a deployment configured
 * with SMTP (as password reset supports) sent password codes but never a crisis alert. Both now use the same transport
 * choice as password reset. Proven over real SMTP into a local catcher; and with no transport they report failure.
 */
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startSmtpSink, type SmtpSink } from "../test/synthetics/support/smtpSink";
import { sendCrisisAlertEmail, sendTherapistInviteEmail } from "./crisisEmail";

let sink: SmtpSink;
let dir: string;

function messages(): string[] {
  return readdirSync(dir).filter((f) => f.endsWith(".eml")).map((f) => readFileSync(path.join(dir, f), "utf8"));
}
const decodeQP = (t: string) => t.replace(/=\r?\n/g, "").replace(/=([0-9A-F]{2})/gi, (_m, h: string) => String.fromCharCode(parseInt(h, 16)));

beforeEach(async () => {
  dir = mkdtempSync(path.join(tmpdir(), "crisis-mail-"));
  sink = await startSmtpSink({ dir });
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("MAILGUN_API_KEY", "");
  vi.stubEnv("MAILGUN_DOMAIN", "");
  vi.stubEnv("RESEND_API_KEY", "");
  vi.stubEnv("SMTP_HOST", "");
  vi.stubEnv("SMTP_URL", `smtp://127.0.0.1:${sink.port}`);
  vi.stubEnv("EMAIL_FROM", "AuXel <no-reply@auxel.test>");
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await sink.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("crisis and invite emails use every configured transport (E2E-007)", () => {
  it("delivers a crisis alert over SMTP with the emergency line and the caregiver's text escaped", async () => {
    const result = await sendCrisisAlertEmail({
      to: "parent@example.test",
      childName: "Sam <b>",
      triggerType: "caregiver_sos",
      severity: "critical",
      triggerPayload: { note: "<script>alert(1)</script>" },
    });

    expect(result.ok).toBe(true);
    const [mail] = messages();
    expect(mail).toContain("X-Sink-Rcpt: parent@example.test");
    const body = decodeQP(mail);
    expect(body).toContain("AuXel is not an emergency or monitoring service.");
    expect(body).not.toMatch(/911/); // owner decision 2026-10-27: never "call 911"
    // Plain text may carry the note as typed; the HTML part must carry it escaped (it is rendered).
    const html = body.split(/\r?\n--/).find((part) => /Content-Type: text\/html/i.test(part)) ?? "";
    expect(html, "an HTML part").not.toBe("");
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
  });

  it("delivers a therapist invite over SMTP with its link", async () => {
    const result = await sendTherapistInviteEmail({
      to: "therapist@example.test",
      childName: "Sam",
      caregiverName: "Alex",
      inviteUrl: "http://localhost/dashboard/therapist/accept?token=" + "a".repeat(48),
      expiresAt: new Date(Date.now() + 86_400_000),
    });

    expect(result.ok).toBe(true);
    expect(decodeQP(messages()[0])).toContain("token=" + "a".repeat(48));
  });

  it("reports failure, and sends nothing, when no transport is configured", async () => {
    vi.stubEnv("SMTP_URL", "");
    const crisis = await sendCrisisAlertEmail({ to: "p@example.test", childName: "Sam", triggerType: "caregiver_sos", severity: "critical", triggerPayload: {} });
    const invite = await sendTherapistInviteEmail({ to: "t@example.test", childName: "Sam", caregiverName: "Alex", inviteUrl: "http://x", expiresAt: new Date() });

    expect(crisis.ok).toBe(false);
    expect(invite.ok).toBe(false);
    expect(messages()).toEqual([]);
  });
});
