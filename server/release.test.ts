import { afterEach, describe, expect, it, vi } from "vitest";
import { healthBody, releaseId } from "./release";

describe("release identity (deploy/rollback verification)", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("reports the build's commit when the bundle is stamped", () => {
    vi.stubEnv("AUXEL_BUILD_SHA", "0123456789abcdef0123456789abcdef01234567");
    expect(releaseId()).toBe("0123456789abcdef0123456789abcdef01234567");
    expect(healthBody()).toEqual({ status: "ok", release: "0123456789abcdef0123456789abcdef01234567" });
  });

  it("reports dev when running from source", () => {
    vi.stubEnv("AUXEL_BUILD_SHA", "");
    expect(releaseId()).toBe("dev");
    expect(healthBody()).toEqual({ status: "ok", release: "dev" });
  });
});
