/** @vitest-environment node */
/**
 * F-5 / SEC-07 (docs/backlog/F-5-server-logs-through-pino.md): a provider's error text can name the recipient
 * ("550 <parent@…>: Recipient address rejected"). The log line keeps the reply but masks the address.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { logger } from "./log";

const RECIPIENT = "parent.fixture@example.com";
const sendMail = vi.fn(async () => {
  throw new Error(`550 5.1.1 <${RECIPIENT}>: Recipient address rejected`);
});
vi.mock("nodemailer", () => ({ default: { createTransport: vi.fn(() => ({ sendMail })) } }));

beforeEach(() => {
  for (const name of ["MAILGUN_API_KEY", "MAILGUN_DOMAIN", "SMTP_URL", "SMTP_SECURE", "SMTP_USER", "RESEND_API_KEY"]) vi.stubEnv(name, undefined);
  vi.stubEnv("SMTP_HOST", "smtp.example");
  vi.stubEnv("SMTP_PORT", "587");
  vi.stubEnv("EMAIL_FROM", "AuXel <no-reply@example.com>");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("password-reset provider error log (F-5)", () => {
  it("logs the SMTP reply with the recipient address masked", async () => {
    // Arrange
    const loggerError = vi.spyOn(logger, "error");
    const { sendPasswordResetEmail } = await import("./passwordResetEmail");

    // Act
    const result = await sendPasswordResetEmail(RECIPIENT, "https://app.example/reset?t=fixture");

    // Assert
    expect(result.ok).toBe(false);
    expect(JSON.stringify(loggerError.mock.calls)).not.toContain(RECIPIENT);
    expect(loggerError).toHaveBeenCalledWith(
      { detail: "550 5.1.1 <[email]>: Recipient address rejected" },
      "[password reset] SMTP error",
    );
  });
});
