import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { logger } from "./log";
import type { VoiceServiceConfig } from "./voiceServiceRuntimeConfig";

const LOCAL_QWEN_URL = "http://127.0.0.1:8080";
const DEFAULT_STARTUP_TIMEOUT_MS = 30 * 60 * 1000;
const PROGRESS_INTERVAL_MS = 30_000;
const LOCAL_DEVELOPMENT_TOKEN = "auxel-local-qwen-loopback-development-token-v1";

type Runtime = {
  env: NodeJS.ProcessEnv;
  platform: NodeJS.Platform;
  arch: string;
  pid: number;
  argv: string[];
  cwd(): string;
};

export type LocalQwenPlan =
  | { action: "skip"; reason: string }
  | { action: "start"; config: VoiceServiceConfig; backend: "mlx" | "torch" };

type StartDependencies = {
  fetch: typeof fetch;
  spawn: typeof spawn;
  exists: typeof existsSync;
  sleep(ms: number): Promise<void>;
  now(): number;
};

const defaultDependencies: StartDependencies = {
  fetch,
  spawn,
  exists: existsSync,
  sleep: (ms) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms)),
  now: Date.now,
};

function isLocalVoiceUrl(value: string | undefined): boolean {
  if (!value) return true;
  try {
    const url = new URL(value);
    return (url.hostname === "127.0.0.1" || url.hostname === "localhost") && url.port === "8080";
  } catch {
    return false;
  }
}

/** Pure startup policy: returns effective values without modifying the caller's environment. */
export function localQwenPlan(runtime: Runtime): LocalQwenPlan {
  if (runtime.env.NODE_ENV !== "development") {
    return { action: "skip", reason: "automatic Qwen startup is development-only" };
  }
  if (runtime.env.VOICE_AUTO_START_QWEN === "0") {
    return { action: "skip", reason: "VOICE_AUTO_START_QWEN=0" };
  }
  if (!isLocalVoiceUrl(runtime.env.VOICE_TTS_SERVICE_URL)) {
    return { action: "skip", reason: "an external voice service is configured" };
  }
  const configuredToken = runtime.env.VOICE_SERVICE_TOKEN?.trim();
  const bindHost = runtime.env.VOICE_BIND_HOST?.trim() || runtime.env.LISTEN_HOST?.trim() || "127.0.0.1";
  if (!configuredToken && !["127.0.0.1", "localhost", "::1"].includes(bindHost)) {
    return { action: "skip", reason: "VOICE_SERVICE_TOKEN is required when local Qwen binds beyond loopback" };
  }
  const token = configuredToken || LOCAL_DEVELOPMENT_TOKEN;
  const url = runtime.env.VOICE_TTS_SERVICE_URL?.trim() || LOCAL_QWEN_URL;
  const backend = runtime.platform === "darwin" && runtime.arch === "arm64" ? "mlx" : "torch";
  return { action: "start", config: { url, token }, backend };
}

async function isHealthy(
  config: VoiceServiceConfig,
  backend: "mlx" | "torch",
  fetchImpl: typeof fetch,
): Promise<boolean> {
  const base = config.url.replace(/\/$/, "");
  try {
    const [healthResponse, authResponse] = await Promise.all([
      fetchImpl(`${base}/health`, { signal: AbortSignal.timeout(1_000) }),
      fetchImpl(`${base}/auth-check`, {
        headers: { "x-auxel-service-token": config.token },
        signal: AbortSignal.timeout(1_000),
      }),
    ]);
    if (!healthResponse.ok || !authResponse.ok) return false;
    const health = await healthResponse.json() as Record<string, unknown>;
    return health.service === "auxel-voice" && health.engine === `qwen3-tts-${backend}`;
  } catch {
    return false;
  }
}

function stopChild(child: ChildProcess): Promise<void> {
  if (child.exitCode != null || child.signalCode != null) return Promise.resolve();
  return new Promise((resolveStop) => {
    const forceTimer = setTimeout(() => child.kill("SIGKILL"), 5_000);
    child.once("exit", () => {
      clearTimeout(forceTimer);
      resolveStop();
    });
    child.kill("SIGTERM");
  });
}

function startupTimeout(raw: string | undefined): number {
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 1_000) return DEFAULT_STARTUP_TIMEOUT_MS;
  return Math.min(Math.floor(parsed), 60 * 60 * 1000);
}

function launcherCandidates(runtime: Runtime): string[] {
  const configured = runtime.env.QWEN_VOICE_LAUNCHER?.trim();
  if (configured) return [resolve(runtime.cwd(), configured)];

  const entryPoint = runtime.argv[1]?.trim();
  const packageJson = runtime.env.npm_package_json?.trim();
  const roots = [
    runtime.env.AUXEL_REPO_ROOT?.trim(),
    runtime.env.CLAUDE_PROJECT_DIR?.trim(),
    runtime.env.GITHUB_WORKSPACE?.trim(),
    runtime.env.npm_config_local_prefix?.trim(),
    packageJson ? dirname(packageJson) : undefined,
    runtime.env.INIT_CWD?.trim(),
    entryPoint ? resolve(dirname(entryPoint), "..") : undefined,
    runtime.cwd(),
  ].filter((root): root is string => Boolean(root));
  return [...new Set(roots.map((root) => resolve(root, "scripts", "start_qwen_voice_service.py")))];
}

export type LocalQwenHandle = {
  status: "skipped" | "started" | "reused" | "unavailable";
  voiceService?: VoiceServiceConfig;
  stop: () => Promise<void>;
};

type StartOptions = {
  signal?: AbortSignal;
  onConfig?: (config: VoiceServiceConfig) => void;
};

/** Best-effort local worker startup. Voice failure never prevents the development app from starting. */
export async function startLocalQwenVoice(
  runtime: Runtime = process,
  dependencies: Partial<StartDependencies> = {},
  options: StartOptions = {},
): Promise<LocalQwenHandle> {
  const deps = { ...defaultDependencies, ...dependencies };
  const plan = localQwenPlan(runtime);
  if (plan.action === "skip") {
    logger.info({ event_type: "local_qwen_skipped", reason: plan.reason }, "local Qwen auto-start skipped");
    return { status: "skipped", stop: async () => undefined };
  }
  // Publish the exact generated token and URL before installation/model download begins. This lets
  // health checks report "starting/unreachable" instead of incorrectly saying "not configured".
  options.onConfig?.(plan.config);

  if (await isHealthy(plan.config, plan.backend, deps.fetch)) {
    logger.info({ event_type: "local_qwen_reused", url: plan.config.url }, "using externally managed local Qwen worker");
    return { status: "reused", voiceService: plan.config, stop: async () => undefined };
  }

  const attemptedLaunchers = launcherCandidates(runtime);
  const launcher = attemptedLaunchers.find((candidate) => deps.exists(candidate));
  if (!launcher) {
    logger.warn(
      { event_type: "local_qwen_unavailable", attempted_launchers: attemptedLaunchers },
      "local Qwen launcher was not found; continuing without voice",
    );
    return { status: "unavailable", stop: async () => undefined };
  }

  const python = runtime.env.PYTHON_BIN?.trim() || (runtime.platform === "win32" ? "python" : "python3");
  let spawnError: Error | null = null;
  const currentSpawnError = (): Error | null => spawnError;
  let child: ChildProcess;
  try {
    child = deps.spawn(python, [launcher], {
      env: {
        ...runtime.env,
        VOICE_SERVICE_TOKEN: plan.config.token,
        QWEN_TTS_BACKEND: plan.backend,
        VOICE_PARENT_PID: String(runtime.pid),
      },
      stdio: ["ignore", "inherit", "inherit"],
    });
    child.once("error", (err) => { spawnError = err; });
  } catch (error) {
    logger.warn({ event_type: "local_qwen_unavailable", error }, "could not launch local Qwen; continuing without voice");
    return { status: "unavailable", stop: async () => undefined };
  }

  logger.info(
    { event_type: "local_qwen_starting", url: plan.config.url, backend: plan.backend, launcher },
    "starting local Qwen; the first dependency install and model download can take several minutes",
  );
  const startedAt = deps.now();
  const deadline = startedAt + startupTimeout(runtime.env.VOICE_QWEN_STARTUP_TIMEOUT_MS);
  let nextProgressLog = startedAt + PROGRESS_INTERVAL_MS;
  while (deps.now() < deadline) {
    if (options.signal?.aborted) break;
    const currentError = currentSpawnError();
    if (await isHealthy(plan.config, plan.backend, deps.fetch)) {
      logger.info({ event_type: "local_qwen_ready", url: plan.config.url }, "local Qwen worker is ready");
      const ownsHealthyWorker = child.exitCode == null && child.signalCode == null && !currentError;
      return {
        status: ownsHealthyWorker ? "started" : "reused",
        voiceService: plan.config,
        stop: ownsHealthyWorker ? () => stopChild(child) : async () => undefined,
      };
    }
    if (currentError || child.exitCode != null || child.signalCode != null) break;
    if (deps.now() >= nextProgressLog) {
      logger.info(
        { event_type: "local_qwen_waiting", elapsed_seconds: Math.round((deps.now() - startedAt) / 1000) },
        "still waiting for local Qwen; first-run downloads may take several minutes",
      );
      nextProgressLog += PROGRESS_INTERVAL_MS;
    }
    await deps.sleep(500);
  }

  await stopChild(child);
  const finalSpawnError = currentSpawnError();
  logger.warn(
    { event_type: "local_qwen_unavailable", aborted: options.signal?.aborted, error: finalSpawnError?.message, exit_code: child.exitCode },
    options.signal?.aborted
      ? "local Qwen startup cancelled during shutdown"
      : "local Qwen did not become ready; continuing without local voice",
  );
  return { status: "unavailable", stop: async () => undefined };
}
