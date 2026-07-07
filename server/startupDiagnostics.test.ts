import { describe, expect, it, afterEach } from "vitest";
import { describeMailgunStatus } from "./startupDiagnostics";

describe("describeMailgunStatus", () => {
  const original = { ...process.env };

  afterEach(() => {
    process.env = { ...original };
  });

  it("reports missing EMAIL_FROM", () => {
    delete process.env.EMAIL_FROM;
    process.env.MAILGUN_API_KEY = "key-test";
    process.env.MAILGUN_DOMAIN = "mg.example.com";
    expect(describeMailgunStatus()).toBe("missing EMAIL_FROM");
  });

  it("reports configured when Mailgun vars present", () => {
    process.env.EMAIL_FROM = "AuXel <noreply@example.com>";
    process.env.MAILGUN_API_KEY = "key-test";
    process.env.MAILGUN_DOMAIN = "mg.example.com";
    expect(describeMailgunStatus()).toBe("configured");
  });
});
