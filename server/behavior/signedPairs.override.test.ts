/** @vitest-environment node */
/** Owner switch (SIGN-1, 2026-12-08): when it lets production show unsigned suggestions, the server says so in its log. */
import { describe, expect, it, vi } from "vitest";
import { logger } from "../log";
import { signoffEnforced } from "./signedPairs";

describe("BLM_SHOW_UNSIGNED_IN_PRODUCTION log", () => {
  it("logs blm_signoff_override once when the switch overrides production, and never when it does not", () => {
    const warn = vi.spyOn(logger, "warn");
    signoffEnforced({ AUXEL_ENV: "production", BLM_SHOW_UNSIGNED_IN_PRODUCTION: "true" } as NodeJS.ProcessEnv);
    // Development never enforces, so the switch overrides nothing there (staging enforces since SIGN-2, 2026-12-23).
    signoffEnforced({ AUXEL_ENV: "development", BLM_SHOW_UNSIGNED_IN_PRODUCTION: "1" } as NodeJS.ProcessEnv);
    expect(warn.mock.calls.filter(([o]) => (o as { event_type?: string }).event_type === "blm_signoff_override")).toHaveLength(0);

    signoffEnforced({ AUXEL_ENV: "production", BLM_SHOW_UNSIGNED_IN_PRODUCTION: "1" } as NodeJS.ProcessEnv);
    signoffEnforced({ AUXEL_ENV: "production", BLM_SHOW_UNSIGNED_IN_PRODUCTION: "1" } as NodeJS.ProcessEnv);
    expect(warn.mock.calls.filter(([o]) => (o as { event_type?: string }).event_type === "blm_signoff_override")).toHaveLength(1);
    warn.mockRestore();
  });
});
