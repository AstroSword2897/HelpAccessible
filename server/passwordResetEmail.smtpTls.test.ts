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
