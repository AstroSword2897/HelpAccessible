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
    const { verifyCaptcha } = await import("./auth");
    await expect(verifyCaptcha({ action: "login", v3Token: "", v2Token: "", checkV2: true })).resolves.toEqual({ ok: true });
  });

  it("fails closed when secrets unset and REQUIRE_CAPTCHA=1", async () => {
    process.env.REQUIRE_CAPTCHA = "1";
    delete process.env.RECAPTCHA_SECRET_KEY;
    delete process.env.RECAPTCHA_V2_SECRET_KEY;
    const { verifyCaptcha } = await import("./auth");
    await expect(verifyCaptcha({ action: "login", v3Token: "tok", v2Token: "tok", checkV2: true })).resolves.toEqual({
      ok: false,
      reason: "captcha_not_configured",
    });
  });

  it("fails closed in production even when REQUIRE_CAPTCHA is unset", async () => {
    process.env.NODE_ENV = "production";
    delete process.env.REQUIRE_CAPTCHA;
    delete process.env.RECAPTCHA_SECRET_KEY;
    delete process.env.RECAPTCHA_V2_SECRET_KEY;
    const { verifyCaptcha } = await import("./auth");
    await expect(verifyCaptcha({ action: "login", v3Token: "tok" })).resolves.toEqual({
      ok: false,
      reason: "captcha_not_configured",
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
    const { verifyCaptcha } = await import("./auth");
    await expect(verifyCaptcha({ action: "login", v3Token: "tok" })).resolves.toEqual({
      ok: false,
      reason: "verify_failed",
    });
  });
});

/** docs/security/CAPTCHA.md §2: one check for every route; the route never decides by looking at the environment. */
describe("verifyCaptcha (one policy for sign-up, login and password reset)", () => {
  const saved = { ...process.env };

  afterEach(() => {
    process.env = { ...saved };
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  function googleSays(body: Record<string, unknown>) {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(body), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  }

  function configure(env: { require?: boolean; v3?: boolean; v2?: boolean }) {
    process.env.NODE_ENV = "test";
    if (env.require) process.env.REQUIRE_CAPTCHA = "1";
    else delete process.env.REQUIRE_CAPTCHA;
    if (env.v3) process.env.RECAPTCHA_SECRET_KEY = "v3-secret";
    else delete process.env.RECAPTCHA_SECRET_KEY;
    if (env.v2) process.env.RECAPTCHA_V2_SECRET_KEY = "v2-secret";
    else delete process.env.RECAPTCHA_V2_SECRET_KEY;
  }

  it("passes without calling Google when captcha is not required and no key is set", async () => {
    configure({});
    const fetchMock = googleSays({ success: false });
    const { verifyCaptcha } = await import("./auth");
    await expect(verifyCaptcha({ action: "login", v3Token: undefined })).resolves.toEqual({ ok: true });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses when captcha is required and the v3 key is missing (the routes used to skip the check here)", async () => {
    configure({ require: true });
    const { verifyCaptcha } = await import("./auth");
    await expect(verifyCaptcha({ action: "signup", v3Token: "tok" })).resolves.toEqual({
      ok: false,
      reason: "captcha_not_configured",
    });
  });

  it("refuses a v3 token minted for a different action", async () => {
    configure({ v3: true });
    googleSays({ success: true, score: 0.9, action: "login" });
    const { verifyCaptcha } = await import("./auth");
    await expect(verifyCaptcha({ action: "forgot_password", v3Token: "tok" })).resolves.toEqual({
      ok: false,
      reason: "action_mismatch",
    });
  });

  it("refuses a score below 0.5, and a response with no score", async () => {
    configure({ v3: true });
    googleSays({ success: true, score: 0.3, action: "login" });
    const { verifyCaptcha } = await import("./auth");
    await expect(verifyCaptcha({ action: "login", v3Token: "tok" })).resolves.toEqual({ ok: false, reason: "low_score" });
    googleSays({ success: true, action: "login" });
    await expect(verifyCaptcha({ action: "login", v3Token: "tok" })).resolves.toEqual({ ok: false, reason: "low_score" });
  });

  it("accepts a matching action with a passing score, and sends only secret and response to Google", async () => {
    configure({ v3: true });
    const fetchMock = googleSays({ success: true, score: 0.9, action: "login" });
    const { verifyCaptcha } = await import("./auth");
    await expect(verifyCaptcha({ action: "login", v3Token: "tok" })).resolves.toEqual({ ok: true });
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const body = new URLSearchParams(String(init.body));
    expect([...body.keys()].sort()).toEqual(["response", "secret"]);
  });

  it("refuses when Google errors, and passes a timeout signal so a hung call cannot hold the request", async () => {
    configure({ v3: true });
    const fetchMock = vi.fn(async () => {
      throw new Error("network down");
    });
    vi.stubGlobal("fetch", fetchMock);
    const { verifyCaptcha } = await import("./auth");
    await expect(verifyCaptcha({ action: "login", v3Token: "tok" })).resolves.toEqual({ ok: false, reason: "verify_failed" });
    expect((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].signal).toBeInstanceOf(AbortSignal);
  });

  it("checks the v2 checkbox token only when asked and the v2 key is set", async () => {
    configure({ v3: true, v2: true });
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      const secret = new URLSearchParams(String(init.body)).get("secret");
      const body = secret === "v2-secret" ? { success: false, "error-codes": ["invalid-input-response"] } : { success: true, score: 0.9, action: "login" };
      return new Response(JSON.stringify(body), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const { verifyCaptcha } = await import("./auth");
    await expect(verifyCaptcha({ action: "login", v3Token: "a", v2Token: "b", checkV2: true })).resolves.toEqual({
      ok: false,
      reason: "v2_checkbox_failed",
    });
    await expect(verifyCaptcha({ action: "forgot_password_x", v3Token: "a" })).resolves.toEqual({ ok: false, reason: "action_mismatch" });
    await expect(verifyCaptcha({ action: "login", v3Token: "a" })).resolves.toEqual({ ok: true });
  });
});
