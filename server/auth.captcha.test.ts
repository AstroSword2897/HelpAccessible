import { afterEach, describe, expect, it, vi } from "vitest";

describe("recaptcha fail-closed (P0.3)", () => {
  const prevRequire = process.env.REQUIRE_CAPTCHA;
  const prevV3 = process.env.RECAPTCHA_SECRET_KEY;
  const prevV2 = process.env.RECAPTCHA_V2_SECRET_KEY;
  const prevNode = process.env.NODE_ENV;

  afterEach(() => {
    process.env.NODE_ENV = prevNode;
    if (prevRequire === undefined) delete process.env.REQUIRE_CAPTCHA;
    else process.env.REQUIRE_CAPTCHA = prevRequire;
    if (prevV3 === undefined) delete process.env.RECAPTCHA_SECRET_KEY;
    else process.env.RECAPTCHA_SECRET_KEY = prevV3;
    if (prevV2 === undefined) delete process.env.RECAPTCHA_V2_SECRET_KEY;
    else process.env.RECAPTCHA_V2_SECRET_KEY = prevV2;
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it("skips when secrets unset and REQUIRE_CAPTCHA off", async () => {
    delete process.env.REQUIRE_CAPTCHA;
    delete process.env.RECAPTCHA_SECRET_KEY;
    delete process.env.RECAPTCHA_V2_SECRET_KEY;
    const { verifyRecaptchaV3, verifyRecaptchaV2 } = await import("./auth");
    await expect(verifyRecaptchaV3("")).resolves.toEqual({ success: true });
    await expect(verifyRecaptchaV2("")).resolves.toEqual({ success: true });
  });

  it("fails closed when secrets unset and REQUIRE_CAPTCHA=1", async () => {
    process.env.REQUIRE_CAPTCHA = "1";
    delete process.env.RECAPTCHA_SECRET_KEY;
    delete process.env.RECAPTCHA_V2_SECRET_KEY;
    const { verifyRecaptchaV3, verifyRecaptchaV2 } = await import("./auth");
    await expect(verifyRecaptchaV3("tok")).resolves.toEqual({
      success: false,
      error: "captcha_not_configured",
    });
    await expect(verifyRecaptchaV2("tok")).resolves.toEqual({
      success: false,
      error: "captcha_not_configured",
    });
  });

  it("fails closed in production even when REQUIRE_CAPTCHA is unset", async () => {
    process.env.NODE_ENV = "production";
    delete process.env.REQUIRE_CAPTCHA;
    delete process.env.RECAPTCHA_SECRET_KEY;
    delete process.env.RECAPTCHA_V2_SECRET_KEY;
    const { verifyRecaptchaV3 } = await import("./auth");
    await expect(verifyRecaptchaV3("tok")).resolves.toEqual({
      success: false,
      error: "captcha_not_configured",
    });
  });

  it("assertCaptchaPolicy throws in production without secrets", async () => {
    process.env.NODE_ENV = "production";
    delete process.env.RECAPTCHA_SECRET_KEY;
    const { assertCaptchaPolicy } = await import("./auth");
    expect(() => assertCaptchaPolicy()).toThrow(/RECAPTCHA_SECRET_KEY/);
  });

  it("fails closed when provider throws", async () => {
    process.env.RECAPTCHA_SECRET_KEY = "secret";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("network down");
      }),
    );
    const { verifyRecaptchaV3 } = await import("./auth");
    await expect(verifyRecaptchaV3("tok", "login")).resolves.toEqual({
      success: false,
      error: "verify_failed",
    });
  });
});
