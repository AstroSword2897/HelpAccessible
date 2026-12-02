/** docs/MAIL_DELIVERABILITY.md §2: production refuses a Mailgun sandbox sender and links to localhost. */
import { describe, expect, it } from "vitest";
import { mailDeliverabilityProblems } from "./mailDeliverabilityPolicy";

const SANDBOX = "sandbox0123456789abcdef0123456789ab.mailgun.org";
const good = {
  NODE_ENV: "production",
  PUBLIC_APP_URL: "https://app.example.com",
  EMAIL_FROM: "AuXel <noreply@mg.example.com>",
  MAILGUN_API_KEY: "key-test",
  MAILGUN_DOMAIN: "mg.example.com",
};

describe("mailDeliverabilityProblems", () => {
  it("accepts a verified sending domain and a real https host", () => {
    expect(mailDeliverabilityProblems(good)).toEqual([]);
  });

  it("refuses a sandbox MAILGUN_DOMAIN, naming the setting and not its value", () => {
    const problems = mailDeliverabilityProblems({ ...good, MAILGUN_DOMAIN: SANDBOX });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/MAILGUN_DOMAIN/);
    expect(problems[0]).not.toContain("sandbox0123");
  });

  it("refuses a sandbox address in EMAIL_FROM, with or without a display name", () => {
    expect(mailDeliverabilityProblems({ ...good, EMAIL_FROM: `AuXel <postmaster@${SANDBOX}>` })[0]).toMatch(/EMAIL_FROM/);
    expect(mailDeliverabilityProblems({ ...good, EMAIL_FROM: `postmaster@${SANDBOX.toUpperCase()}` })[0]).toMatch(/EMAIL_FROM/);
  });

  it.each(["https://localhost", "https://localhost:8443/", "https://127.0.0.1", "https://[::1]", "https://app.local", "https://auxel.localhost"])(
    "refuses PUBLIC_APP_URL %s: mail would link to it",
    (url) => {
      const problems = mailDeliverabilityProblems({ ...good, PUBLIC_APP_URL: url });
      expect(problems).toHaveLength(1);
      expect(problems[0]).toMatch(/PUBLIC_APP_URL/);
    },
  );

  it("production with no mail transport (the deploy drill and inbox probe) is not refused for https://localhost", () => {
    expect(mailDeliverabilityProblems({ NODE_ENV: "production", PUBLIC_APP_URL: "https://localhost" })).toEqual([]);
  });

  it("an SMTP-only production server is held to the same link rule", () => {
    const problems = mailDeliverabilityProblems({ NODE_ENV: "production", PUBLIC_APP_URL: "https://localhost", SMTP_URL: "smtps://mail.example.com" });
    expect(problems[0]).toMatch(/PUBLIC_APP_URL/);
  });

  it("development is unchanged: a sandbox sender and https://localhost still work locally", () => {
    expect(mailDeliverabilityProblems({ NODE_ENV: "development", PUBLIC_APP_URL: "https://localhost", EMAIL_FROM: `a@${SANDBOX}`, MAILGUN_DOMAIN: SANDBOX })).toEqual([]);
  });
});
