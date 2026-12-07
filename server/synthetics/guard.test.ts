import { describe, expect, it, afterEach } from "vitest";
import { isSyntheticsEnabled, syntheticRequestBypassesCaptcha } from "./guard";
import type { Request } from "express";

const SECRET = "s3cret-value-long-enough";

function fakeRequest(opts: { secret?: string; sessionEmail?: string; bodyEmail?: unknown }): Request {
  return {
    get: (name: string) => (name.toLowerCase() === "x-synthetic-secret" ? opts.secret : undefined),
    sessionUser: opts.sessionEmail ? { id: 1, email: opts.sessionEmail, name: "S" } : undefined,
    body: opts.bodyEmail === undefined ? {} : { email: opts.bodyEmail },
  } as unknown as Request;
}

describe("synthetics guard", () => {
  const original = { ...process.env };

  afterEach(() => {
    process.env = { ...original };
  });

  it("is off unless SYNTHETICS_ENABLED is set", () => {
    delete process.env.SYNTHETICS_ENABLED;
    expect(isSyntheticsEnabled()).toBe(false);
  });

  // Sweep B-5: the secret alone used to lift captcha and every rate limit for ANY account.
  describe("bypass needs the secret AND a synthetic account", () => {
    const synthetic = "su-001@synthetic.auxel.test";
    const real = "parent@example.org";

    function enable() {
      process.env.SYNTHETICS_ENABLED = "1";
      process.env.SYNTHETICS_SHARED_SECRET = SECRET;
    }

    it("allows: secret + synthetic body email, before login", () => {
      enable();
      expect(syntheticRequestBypassesCaptcha(fakeRequest({ secret: SECRET, bodyEmail: synthetic }))).toBe(true);
    });

    it("allows: secret + signed-in synthetic account", () => {
      enable();
      expect(syntheticRequestBypassesCaptcha(fakeRequest({ secret: SECRET, sessionEmail: synthetic }))).toBe(true);
    });

    it("denies: secret + real body email (password guessing against a real family)", () => {
      enable();
      expect(syntheticRequestBypassesCaptcha(fakeRequest({ secret: SECRET, bodyEmail: real }))).toBe(false);
    });

    it("denies: secret + signed-in real account, even when the body names a synthetic email", () => {
      enable();
      expect(syntheticRequestBypassesCaptcha(fakeRequest({ secret: SECRET, sessionEmail: real, bodyEmail: synthetic }))).toBe(false);
    });

    it("denies: secret with no account at all (anonymous request)", () => {
      enable();
      expect(syntheticRequestBypassesCaptcha(fakeRequest({ secret: SECRET }))).toBe(false);
    });

    it("denies: a non-string body email", () => {
      enable();
      expect(syntheticRequestBypassesCaptcha(fakeRequest({ secret: SECRET, bodyEmail: [synthetic] }))).toBe(false);
    });

    it("denies: synthetic account with a wrong or missing secret", () => {
      enable();
      expect(syntheticRequestBypassesCaptcha(fakeRequest({ secret: "nope", bodyEmail: synthetic }))).toBe(false);
      expect(syntheticRequestBypassesCaptcha(fakeRequest({ bodyEmail: synthetic }))).toBe(false);
    });

    it("denies: synthetics switched off, even with the right secret and a synthetic account", () => {
      enable();
      delete process.env.SYNTHETICS_ENABLED;
      expect(syntheticRequestBypassesCaptcha(fakeRequest({ secret: SECRET, bodyEmail: synthetic }))).toBe(false);
    });
  });
});
