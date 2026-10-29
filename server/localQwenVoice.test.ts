import { describe, expect, it } from "vitest";
import { localQwenPlan } from "./localQwenVoice";

function runtime(env: NodeJS.ProcessEnv, platform: NodeJS.Platform = "darwin", arch = "arm64") {
  return { env: { ...env }, platform, arch };
}

describe("local Qwen startup policy", () => {
  it("starts automatically for Apple Silicon development and configures internal credentials", () => {
    const target = runtime({ NODE_ENV: "development" });
    const plan = localQwenPlan(target);

    expect(plan).toMatchObject({ action: "start", url: "http://127.0.0.1:8080" });
    expect(target.env.VOICE_SERVICE_TOKEN).toHaveLength(64);
    expect(target.env.VOICE_TTS_SERVICE_URL).toBe("http://127.0.0.1:8080");
  });

  it("never spawns the local model in production", () => {
    expect(localQwenPlan(runtime({ NODE_ENV: "production" }))).toEqual({
      action: "skip",
      reason: "automatic Qwen startup is development-only",
    });
  });

  it("preserves an explicitly configured cloud voice service", () => {
    expect(
      localQwenPlan(runtime({
        NODE_ENV: "development",
        VOICE_TTS_SERVICE_URL: "https://voice.internal.example",
      })),
    ).toEqual({ action: "skip", reason: "an external voice service is configured" });
  });

  it("does not attempt to run MLX on unsupported hardware", () => {
    expect(localQwenPlan(runtime({ NODE_ENV: "development" }, "linux", "x64"))).toEqual({
      action: "skip",
      reason: "local Qwen MLX requires an Apple Silicon Mac",
    });
  });

  it("can be disabled explicitly", () => {
    expect(localQwenPlan(runtime({ NODE_ENV: "development", VOICE_AUTO_START_QWEN: "0" }))).toEqual({
      action: "skip",
      reason: "VOICE_AUTO_START_QWEN=0",
    });
  });
});
