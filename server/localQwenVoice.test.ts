import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";
import { localQwenPlan, startLocalQwenVoice } from "./localQwenVoice";

function runtime(env: NodeJS.ProcessEnv, platform: NodeJS.Platform = "darwin", arch = "arm64") {
  return { env: { ...env }, platform, arch, pid: 1234, argv: ["node", "/repo/server/index.ts"], cwd: () => "/repo" };
}

function response(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

class FakeChild extends EventEmitter {
  exitCode: number | null = null;
  signalCode: NodeJS.Signals | null = null;
  kill = vi.fn((signal: NodeJS.Signals = "SIGTERM") => {
    this.signalCode = signal;
    this.emit("exit", null, signal);
    return true;
  });
}

describe("local Qwen startup policy", () => {
  it("returns credentials without mutating the environment", () => {
    const target = runtime({ NODE_ENV: "development" });
    const original = { ...target.env };
    const plan = localQwenPlan(target);

    expect(plan).toMatchObject({
      action: "start",
      config: { url: "http://127.0.0.1:8080" },
      backend: "mlx",
    });
    expect(plan.action === "start" && plan.config.token).toMatch(/^auxel-local-qwen-loopback/);
    expect(target.env).toEqual(original);
  });

  it("uses the same loopback credential across concurrent development app instances", () => {
    const first = localQwenPlan(runtime({ NODE_ENV: "development" }));
    const second = localQwenPlan(runtime({ NODE_ENV: "development" }, "darwin", "arm64"));

    expect(first.action).toBe("start");
    expect(second.action).toBe("start");
    expect(first.action === "start" && second.action === "start" && first.config.token)
      .toBe(second.action === "start" ? second.config.token : "");
  });

  it("never spawns the local model in production", () => {
    expect(localQwenPlan(runtime({ NODE_ENV: "production" }))).toEqual({
      action: "skip",
      reason: "automatic Qwen startup is development-only",
    });
  });

  it("preserves an explicitly configured cloud voice service", () => {
    expect(localQwenPlan(runtime({
      NODE_ENV: "development",
      VOICE_TTS_SERVICE_URL: "https://voice.internal.example",
    }))).toEqual({ action: "skip", reason: "an external voice service is configured" });
  });

  it.each([
    ["linux", "x64"],
    ["win32", "x64"],
    ["darwin", "x64"],
  ] as const)("selects PyTorch on %s/%s", (platform, arch) => {
    expect(localQwenPlan(runtime({ NODE_ENV: "development" }, platform, arch))).toMatchObject({
      action: "start",
      backend: "torch",
    });
  });

  it("can be disabled explicitly", () => {
    expect(localQwenPlan(runtime({ NODE_ENV: "development", VOICE_AUTO_START_QWEN: "0" }))).toEqual({
      action: "skip",
      reason: "VOICE_AUTO_START_QWEN=0",
    });
  });

  it("requires an explicit token when the worker binds beyond loopback", () => {
    expect(localQwenPlan(runtime({
      NODE_ENV: "development",
      VOICE_BIND_HOST: "0.0.0.0",
    }))).toEqual({
      action: "skip",
      reason: "VOICE_SERVICE_TOKEN is required when local Qwen binds beyond loopback",
    });
  });
});

describe("local Qwen worker lifecycle", () => {
  it("reuses only a worker with the expected identity and accepted token", async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request) =>
      String(url).endsWith("/health")
        ? response({ service: "auxel-voice", engine: "qwen3-tts-mlx" })
        : response({ ok: true }));
    const spawnMock = vi.fn();

    const handle = await startLocalQwenVoice(runtime({
      NODE_ENV: "development",
      VOICE_SERVICE_TOKEN: "a-long-enough-development-token",
    }), { fetch: fetchMock as typeof fetch, spawn: spawnMock as never });

    expect(handle.status).toBe("reused");
    expect(handle.voiceService?.token).toBe("a-long-enough-development-token");
    expect(spawnMock).not.toHaveBeenCalled();
  });

  it("spawns, waits for readiness, passes ownership metadata, and stops its worker", async () => {
    let healthRound = 0;
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      if (String(url).endsWith("/health")) {
        healthRound += 1;
        return healthRound === 1
          ? response({}, 503)
          : response({ service: "auxel-voice", engine: "qwen3-tts-torch" });
      }
      return healthRound === 1 ? response({}, 401) : response({ ok: true });
    });
    const child = new FakeChild();
    const spawnMock = vi.fn(() => child);
    const target = runtime({ NODE_ENV: "development" }, "linux", "x64");

    const handle = await startLocalQwenVoice(target, {
      fetch: fetchMock as typeof fetch,
      spawn: spawnMock as never,
      exists: () => true,
      sleep: async () => undefined,
    });

    expect(handle.status).toBe("started");
    expect(spawnMock).toHaveBeenCalledWith("python3", ["/repo/scripts/start_qwen_voice_service.py"], expect.objectContaining({
      env: expect.objectContaining({ QWEN_TTS_BACKEND: "torch", VOICE_PARENT_PID: "1234" }),
    }));
    await handle.stop();
    expect(child.kill).toHaveBeenCalledWith("SIGTERM");
  });

  it("finds the repository launcher when an IDE runs the app from a scratch cwd", async () => {
    let healthRound = 0;
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      if (String(url).endsWith("/health")) {
        healthRound += 1;
        return healthRound === 1
          ? response({}, 503)
          : response({ service: "auxel-voice", engine: "qwen3-tts-mlx" });
      }
      return healthRound === 1 ? response({}, 401) : response({ ok: true });
    });
    const child = new FakeChild();
    const spawnMock = vi.fn(() => child);
    const scratchRuntime = {
      ...runtime({
        NODE_ENV: "development",
        CLAUDE_PROJECT_DIR: "/Users/nani/HelpAccessible",
      }),
      argv: ["node", "/private/tmp/claude/scratchpad/preview.ts"],
      cwd: () => "/private/tmp/claude/scratchpad",
    };

    const handle = await startLocalQwenVoice(scratchRuntime, {
      fetch: fetchMock as typeof fetch,
      spawn: spawnMock as never,
      exists: (candidate) => candidate === "/Users/nani/HelpAccessible/scripts/start_qwen_voice_service.py",
      sleep: async () => undefined,
    });

    expect(handle.status).toBe("started");
    expect(spawnMock).toHaveBeenCalledWith(
      "python3",
      ["/Users/nani/HelpAccessible/scripts/start_qwen_voice_service.py"],
      expect.any(Object),
    );
    await handle.stop();
  });

  it("continues without voice when the launcher is missing", async () => {
    const fetchMock = vi.fn(async () => response({}, 503));
    const spawnMock = vi.fn();
    const onConfig = vi.fn();

    const handle = await startLocalQwenVoice(runtime({ NODE_ENV: "development" }), {
      fetch: fetchMock as typeof fetch,
      spawn: spawnMock as never,
      exists: () => false,
    }, { onConfig });

    expect(handle.status).toBe("unavailable");
    expect(onConfig).toHaveBeenCalledWith(expect.objectContaining({ url: "http://127.0.0.1:8080" }));
    expect(spawnMock).not.toHaveBeenCalled();
  });

  it("returns unavailable when the child exits before becoming healthy", async () => {
    const child = new FakeChild();
    child.exitCode = 1;
    const handle = await startLocalQwenVoice(runtime({ NODE_ENV: "development" }), {
      fetch: vi.fn(async () => response({}, 503)) as typeof fetch,
      spawn: vi.fn(() => child) as never,
      exists: () => true,
      sleep: async () => undefined,
    });

    expect(handle.status).toBe("unavailable");
    expect(child.kill).not.toHaveBeenCalled();
  });

  it("reuses a concurrently started worker when its own child loses the port race", async () => {
    let healthRound = 0;
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      if (String(url).endsWith("/health")) {
        healthRound += 1;
        return healthRound === 1
          ? response({}, 503)
          : response({ service: "auxel-voice", engine: "qwen3-tts-mlx" });
      }
      return healthRound === 1 ? response({}, 401) : response({ ok: true });
    });
    const child = new FakeChild();
    child.exitCode = 1;

    const handle = await startLocalQwenVoice(runtime({ NODE_ENV: "development" }), {
      fetch: fetchMock as typeof fetch,
      spawn: vi.fn(() => child) as never,
      exists: () => true,
      sleep: async () => undefined,
    });

    expect(handle.status).toBe("reused");
    await handle.stop();
    expect(child.kill).not.toHaveBeenCalled();
  });

  it("stops an owned worker after the configured readiness timeout", async () => {
    const child = new FakeChild();
    let clock = 0;
    const handle = await startLocalQwenVoice(runtime({
      NODE_ENV: "development",
      VOICE_QWEN_STARTUP_TIMEOUT_MS: "1000",
    }), {
      fetch: vi.fn(async () => response({}, 503)) as typeof fetch,
      spawn: vi.fn(() => child) as never,
      exists: () => true,
      sleep: async () => undefined,
      now: () => (clock += 600),
    });

    expect(handle.status).toBe("unavailable");
    expect(child.kill).toHaveBeenCalledWith("SIGTERM");
  });
});
