/** @vitest-environment node */
/**
 * B4-T: password-reset mail carries reset links and codes. In production, SMTP on a STARTTLS port must upgrade
 * to TLS (requireTLS); nodemailer's default only upgrades when the server offers it, so a stripped offer would
 * send credentials and links in clear text.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const createTransport = vi.fn(() => ({ sendMail: vi.fn(async () => ({ accepted: ["to@example.com"], rejected: [], messageId: "m1" })) }));
vi.mock("nodemailer", () => ({ default: { createTransport } }));

beforeEach(() => {
  createTransport.mockClear();
  for (const name of ["MAILGUN_API_KEY", "MAILGUN_DOMAIN", "SMTP_URL", "SMTP_SECURE", "SMTP_USER", "AUXEL_ENV", "RESEND_API_KEY"]) vi.stubEnv(name, undefined);
  vi.stubEnv("SMTP_HOST", "smtp.example");
  vi.stubEnv("EMAIL_FROM", "AuXel <no-reply@example.com>");
});
afterEach(() => vi.unstubAllEnvs());

async function transportOptions(): Promise<Record<string, unknown>> {
  const { sendPasswordResetEmail } = await import("./passwordResetEmail");
  await sendPasswordResetEmail("to@example.com", "https://app.example/reset?t=fixture");
  expect(createTransport).toHaveBeenCalledTimes(1);
  return createTransport.mock.calls[0][0] as Record<string, unknown>;
}

describe("SMTP TLS for password-reset mail (B4-T)", () => {
  it("production on port 587 requires STARTTLS", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("SMTP_PORT", "587");
    expect(await transportOptions()).toMatchObject({ secure: false, requireTLS: true });
  });

  it("development keeps nodemailer's default (a local catcher may have no TLS)", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("SMTP_PORT", "587");
    expect(await transportOptions()).toMatchObject({ secure: false, requireTLS: false });
  });

  it("implicit TLS (465) is already encrypted", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("SMTP_PORT", "465");
    expect(await transportOptions()).toMatchObject({ secure: true, requireTLS: false });
  });
});

// nodemailer 10 types accepted/rejected as optional. A result without them is an unknown outcome: it must be reported
// as a failed send (as nodemailer 8's .map on undefined was), never as delivered.
describe("SMTP send result without recipient lists (nodemailer 10)", () => {
  it("reports a failed send, not a success", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("SMTP_PORT", "587");
    createTransport.mockImplementationOnce(() => ({ sendMail: vi.fn(async () => ({ messageId: "m2" })) }) as never);
    const { sendPasswordResetEmail } = await import("./passwordResetEmail");
    const result = await sendPasswordResetEmail("to@example.com", "https://app.example/reset?t=fixture");
    expect(result.ok).toBe(false);
    expect(result).toMatchObject({ provider: "smtp", failureReason: "request_failed", accepted: [] });
  });

  it("still reports delivery when both lists are present", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("SMTP_PORT", "587");
    const { sendPasswordResetEmail } = await import("./passwordResetEmail");
    const result = await sendPasswordResetEmail("to@example.com", "https://app.example/reset?t=fixture");
    expect(result).toMatchObject({ ok: true, provider: "smtp", accepted: ["to@example.com"], rejected: [] });
  });
});
