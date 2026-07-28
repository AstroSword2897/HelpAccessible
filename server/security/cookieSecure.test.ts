import { describe, expect, it, afterEach } from "vitest";
import { shouldUseSecureCookies } from "./cookieSecure";

describe("shouldUseSecureCookies", () => {
  const original = { ...process.env };

  afterEach(() => {
    process.env = { ...original };
  });

  it("is true when PUBLIC_APP_URL is https", () => {
    delete process.env.COOKIE_SECURE;
    process.env.PUBLIC_APP_URL = "https://localhost";
    process.env.NODE_ENV = "development";
    expect(shouldUseSecureCookies()).toBe(true);
  });

  it("is true when URL unset (defaults to https://localhost)", () => {
    delete process.env.COOKIE_SECURE;
    delete process.env.PUBLIC_APP_URL;
    delete process.env.APP_URL;
    process.env.NODE_ENV = "development";
    expect(shouldUseSecureCookies()).toBe(true);
  });

  it("is false for http PUBLIC_APP_URL", () => {
    delete process.env.COOKIE_SECURE;
    process.env.PUBLIC_APP_URL = "http://localhost:3000";
    process.env.NODE_ENV = "development";
    expect(shouldUseSecureCookies()).toBe(false);
  });

  it("respects COOKIE_SECURE=1 even on http URL", () => {
    process.env.COOKIE_SECURE = "1";
    process.env.PUBLIC_APP_URL = "http://localhost:3000";
    process.env.NODE_ENV = "development";
    expect(shouldUseSecureCookies()).toBe(true);
  });

  it("respects COOKIE_SECURE=0 even in production", () => {
    process.env.COOKIE_SECURE = "0";
    process.env.PUBLIC_APP_URL = "https://app.example.com";
    process.env.NODE_ENV = "production";
    expect(shouldUseSecureCookies()).toBe(false);
  });
});
