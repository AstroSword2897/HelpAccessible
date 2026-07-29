import { describe, expect, it, afterEach } from "vitest";
import { shouldUseSecureCookies } from "./cookieSecure";
import {
  allowInsecurePublicUrl,
  allowPublicBind,
  assertTransportPolicy,
  describeTransportStatus,
  getListenHost,
  isPublicBindHost,
  resolvePublicAppUrl,
  shouldIncludeSessionCorrelationInLogs,
} from "./transportPolicy";

describe("HTTPS-first transport policy", () => {
  const original = { ...process.env };

  afterEach(() => {
    process.env = { ...original };
  });

  describe("resolvePublicAppUrl / getListenHost", () => {
    it("defaults public URL to https://localhost in development when unset", () => {
      process.env.NODE_ENV = "development";
      delete process.env.PUBLIC_APP_URL;
      delete process.env.APP_URL;
      expect(resolvePublicAppUrl()).toBe("https://localhost");
    });

    it("requires explicit PUBLIC_APP_URL in production (empty when unset)", () => {
      process.env.NODE_ENV = "production";
      delete process.env.PUBLIC_APP_URL;
      delete process.env.APP_URL;
      expect(resolvePublicAppUrl()).toBe("");
    });

    it("defaults listen host to 127.0.0.1 in production", () => {
      process.env.NODE_ENV = "production";
      delete process.env.LISTEN_HOST;
      expect(getListenHost()).toBe("127.0.0.1");
    });

    it("resolves LISTEN_HOST=0.0.0.0 as a public bind host string", () => {
      process.env.NODE_ENV = "production";
      process.env.LISTEN_HOST = "0.0.0.0";
      expect(getListenHost()).toBe("0.0.0.0");
      expect(isPublicBindHost(getListenHost())).toBe(true);
    });
  });

  describe("shouldUseSecureCookies", () => {
    it("is true when public URL defaults to https (dev, unset)", () => {
      delete process.env.COOKIE_SECURE;
      delete process.env.PUBLIC_APP_URL;
      delete process.env.APP_URL;
      process.env.NODE_ENV = "development";
      expect(shouldUseSecureCookies()).toBe(true);
    });

    it("is false for explicit http PUBLIC_APP_URL", () => {
      delete process.env.COOKIE_SECURE;
      process.env.PUBLIC_APP_URL = "http://localhost:3000";
      process.env.NODE_ENV = "development";
      expect(shouldUseSecureCookies()).toBe(false);
    });

    it("respects COOKIE_SECURE=0 even on https URL", () => {
      process.env.COOKIE_SECURE = "0";
      process.env.PUBLIC_APP_URL = "https://app.example.com";
      process.env.NODE_ENV = "production";
      expect(shouldUseSecureCookies()).toBe(false);
    });
  });

  describe("assertTransportPolicy", () => {
    it("allows development with default https://localhost", () => {
      process.env.NODE_ENV = "development";
      delete process.env.PUBLIC_APP_URL;
      delete process.env.APP_URL;
      delete process.env.COOKIE_SECURE;
      delete process.env.ALLOW_INSECURE_PUBLIC_URL;
      expect(() => assertTransportPolicy()).not.toThrow();
    });

    it("refuses development http PUBLIC_APP_URL without escape hatch", () => {
      process.env.NODE_ENV = "development";
      process.env.PUBLIC_APP_URL = "http://localhost:3000";
      delete process.env.ALLOW_INSECURE_PUBLIC_URL;
      expect(() => assertTransportPolicy()).toThrow(/must be https/);
    });

    it("allows development http only with ALLOW_INSECURE_PUBLIC_URL=1", () => {
      process.env.NODE_ENV = "development";
      process.env.PUBLIC_APP_URL = "http://localhost:3000";
      process.env.ALLOW_INSECURE_PUBLIC_URL = "1";
      expect(allowInsecurePublicUrl()).toBe(true);
      expect(() => assertTransportPolicy()).not.toThrow();
    });

    it("never honors ALLOW_INSECURE_PUBLIC_URL in production", () => {
      process.env.NODE_ENV = "production";
      process.env.PUBLIC_APP_URL = "http://example.com";
      process.env.ALLOW_INSECURE_PUBLIC_URL = "1";
      expect(allowInsecurePublicUrl()).toBe(false);
      expect(() => assertTransportPolicy()).toThrow(/must be https/);
    });

    it("refuses production when PUBLIC_APP_URL missing", () => {
      process.env.NODE_ENV = "production";
      delete process.env.PUBLIC_APP_URL;
      delete process.env.APP_URL;
      delete process.env.COOKIE_SECURE;
      expect(() => assertTransportPolicy()).toThrow(/required/);
    });

    it("refuses production http PUBLIC_APP_URL with Secure=false", () => {
      process.env.NODE_ENV = "production";
      process.env.PUBLIC_APP_URL = "http://example.com";
      delete process.env.COOKIE_SECURE;
      delete process.env.ALLOW_INSECURE_PUBLIC_URL;
      expect(shouldUseSecureCookies()).toBe(false);
      let message = "";
      try {
        assertTransportPolicy();
      } catch (err) {
        message = err instanceof Error ? err.message : String(err);
      }
      expect(message).toMatch(/must be https/);
      expect(message).toMatch(/Secure/);
    });

    it("allows production https PUBLIC_APP_URL", () => {
      process.env.NODE_ENV = "production";
      process.env.PUBLIC_APP_URL = "https://app.example.com/";
      delete process.env.COOKIE_SECURE;
      delete process.env.LISTEN_HOST;
      delete process.env.ALLOW_PUBLIC_BIND;
      expect(() => assertTransportPolicy()).not.toThrow();
    });

    it("refuses COOKIE_SECURE=0 in production", () => {
      process.env.NODE_ENV = "production";
      process.env.PUBLIC_APP_URL = "https://app.example.com";
      process.env.COOKIE_SECURE = "0";
      expect(() => assertTransportPolicy()).toThrow(/COOKIE_SECURE/);
    });

    it("refuses production LISTEN_HOST=0.0.0.0 without ALLOW_PUBLIC_BIND", () => {
      process.env.NODE_ENV = "production";
      process.env.PUBLIC_APP_URL = "https://app.example.com";
      process.env.LISTEN_HOST = "0.0.0.0";
      delete process.env.COOKIE_SECURE;
      delete process.env.ALLOW_PUBLIC_BIND;
      expect(allowPublicBind()).toBe(false);
      expect(() => assertTransportPolicy()).toThrow(/LISTEN_HOST/);
    });

    it("allows production public bind only with ALLOW_PUBLIC_BIND=1", () => {
      process.env.NODE_ENV = "production";
      process.env.PUBLIC_APP_URL = "https://app.example.com";
      process.env.LISTEN_HOST = "0.0.0.0";
      process.env.ALLOW_PUBLIC_BIND = "1";
      delete process.env.COOKIE_SECURE;
      expect(allowPublicBind()).toBe(true);
      expect(() => assertTransportPolicy()).not.toThrow();
    });
  });

  describe("session log correlation + status", () => {
    it("omits session correlation by default in production", () => {
      process.env.NODE_ENV = "production";
      delete process.env.LOG_INCLUDE_SESSION_CORRELATION;
      expect(shouldIncludeSessionCorrelationInLogs()).toBe(false);
    });

    it("describes private HTTP bind vs public HTTPS", () => {
      process.env.NODE_ENV = "development";
      process.env.PUBLIC_APP_URL = "https://localhost";
      delete process.env.LISTEN_HOST;
      expect(describeTransportStatus()).toMatch(/private HTTP/);
      expect(describeTransportStatus()).toMatch(/https:\/\/localhost/);
    });
  });
});
