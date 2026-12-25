/** @vitest-environment node */
/** SIGN-1 (owner, 2026-12-24): when BLM_REQUIRE_SIGNOFF=1 makes production refuse unsigned suggestions, the log says so once. */
import { describe, expect, it, vi } from "vitest";
import { logger } from "../log";
import { signoffEnforced } from "./signedPairs";

describe("BLM_REQUIRE_SIGNOFF log", () => {
  it("logs blm_signoff_required once when production enforces, and never when it does not", () => {
    const info = vi.spyOn(logger, "info");
    const required = (o: unknown) => (o as { event_type?: string }).event_type === "blm_signoff_required";
    signoffEnforced({ AUXEL_ENV: "production" } as NodeJS.ProcessEnv);
    signoffEnforced({ AUXEL_ENV: "production", BLM_REQUIRE_SIGNOFF: "true" } as NodeJS.ProcessEnv);
    signoffEnforced({ AUXEL_ENV: "staging", BLM_REQUIRE_SIGNOFF: "1" } as NodeJS.ProcessEnv);
    expect(info.mock.calls.filter(([o]) => required(o))).toHaveLength(0);

    signoffEnforced({ AUXEL_ENV: "production", BLM_REQUIRE_SIGNOFF: "1" } as NodeJS.ProcessEnv);
    signoffEnforced({ AUXEL_ENV: "production", BLM_REQUIRE_SIGNOFF: "1" } as NodeJS.ProcessEnv);
    expect(info.mock.calls.filter(([o]) => required(o))).toHaveLength(1);
    info.mockRestore();
  });
});
