import { randomBytes } from "node:crypto";
import { spawn, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";
import { logger } from "./log";

const LOCAL_QWEN_URL = "http://127.0.0.1:8080";
const STARTUP_TIMEOUT_MS = 10 * 60 * 1000;

type Runtime = {
  env: NodeJS.ProcessEnv;
  platform: NodeJS.Platform;
  arch: string;
};

export type LocalQwenPlan =
  | { action: "skip"; reason: string }
  | { action: "start"; url: string; token: string };

function isLocalVoiceUrl(value: string | undefined): boolean {
  if (!value) return true;
  try {
    const url = new URL(value);
    return (url.hostname === "127.0.0.1" || url.hostname === "localhost") && url.port === "8080";
  } catch {
    return false;
  }
}

/** Pure startup policy, exported so unsupported hosts and production behavior stay testable. */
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
  if (runtime.platform !== "darwin" || runtime.arch !== "arm64") {
    return { action: "skip", reason: "local Qwen MLX requires an Apple Silicon Mac" };
  }

  const token = runtime.env.VOICE_SERVICE_TOKEN?.trim() || randomBytes(32).toString("hex");
  runtime.env.VOICE_TTS_SERVICE_URL = runtime.env.VOICE_TTS_SERVICE_URL?.trim() || LOCAL_QWEN_URL;
  runtime.env.VOICE_SERVICE_TOKEN = token;
  return { action: "start", url: runtime.env.VOICE_TTS_SERVICE_URL, token };
}

async function isHealthy(url: string): Promise<boolean> {
  try {
    const response = await fetch(`${url.replace(/\/$/, "")}/health`, {
      signal: AbortSignal.timeout(1_000),
    });
    return response.ok;
  } catch {
    return false;
  }
}

function stopChild(child: ChildProcess): Promise<void> {
  if (child.exitCode != null || child.signalCode != null) return Promise.resolve();
  return new Promise((resolve) => {
    const forceTimer = setTimeout(() => child.kill("SIGKILL"), 5_000);
    child.once("exit", () => {
      clearTimeout(forceTimer);
      resolve();
    });
    child.kill("SIGTERM");
  });
}

export type LocalQwenHandle = { started: boolean; stop: () => Promise<void> };

/** Starts and waits for the local worker, or returns a no-op when cloud/production config is in use. */
export async function startLocalQwenVoice(runtime: Runtime = process): Promise<LocalQwenHandle> {
  const plan = localQwenPlan(runtime);
  if (plan.action === "skip") {
    logger.info({ event_type: "local_qwen_skipped", reason: plan.reason }, "local Qwen auto-start skipped");
    return { started: false, stop: async () => undefined };
  }

  if (await isHealthy(plan.url)) {
    logger.info({ event_type: "local_qwen_reused", url: plan.url }, "using existing local Qwen worker");
    return { started: false, stop: async () => undefined };
  }

  const script = fileURLToPath(new URL("../scripts/start-qwen-voice-service.sh", import.meta.url));
  const child = spawn(script, [], {
    env: { ...runtime.env, VOICE_SERVICE_TOKEN: plan.token },
    stdio: ["ignore", "inherit", "inherit"],
  });
  logger.info({ event_type: "local_qwen_starting", url: plan.url }, "starting local Qwen worker");

  const deadline = Date.now() + STARTUP_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (child.exitCode != null || child.signalCode != null) {
      throw new Error(`Local Qwen worker exited before becoming healthy (code ${child.exitCode ?? child.signalCode}).`);
    }
    if (await isHealthy(plan.url)) {
      logger.info({ event_type: "local_qwen_ready", url: plan.url }, "local Qwen worker is ready");
      return { started: true, stop: () => stopChild(child) };
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }

  await stopChild(child);
  throw new Error("Local Qwen worker did not become healthy within 10 minutes.");
}
