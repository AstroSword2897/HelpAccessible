import { CircuitBreaker } from "./circuitBreaker";
import { logger } from "./log";

export type PredictTilesResult =
  | {
      ok: true;
      rankedTileIds: string[];
      confidence: number;
      modelVersion: string;
      featureSnapshotHash?: string;
    }
  | { ok: false; reason: "timeout" | "circuit_open" | "error" | "disabled" };

const breaker = new CircuitBreaker(5, 30_000);

export function inferenceEnabled(): boolean {
  const raw = process.env.AAC_INFERENCE_ENABLED?.trim().toLowerCase();
  return raw === "1" || raw === "true" || raw === "yes" || raw === "on";
}

export function getInferenceServiceUrl(): string | undefined {
  const raw = process.env.INFERENCE_SERVICE_URL?.trim();
  return raw ? raw.replace(/\/$/, "") : undefined;
}

/** Shared secret presented to inference-service (X-Auxel-Service-Token); required at boot when enabled. */
export function getInferenceServiceToken(): string | undefined {
  return process.env.INFERENCE_SERVICE_TOKEN?.trim() || undefined;
}

export async function predictTiles(input: {
  childId: number;
  boardId: string;
  prevTileId?: string;
  candidateTileIds: string[];
  fetchImpl?: typeof fetch;
}): Promise<PredictTilesResult> {
  if (!inferenceEnabled()) return { ok: false, reason: "disabled" };
  if (breaker.open) return { ok: false, reason: "circuit_open" };
  const base = getInferenceServiceUrl();
  if (!base) return { ok: false, reason: "error" };

  const fetchImpl = input.fetchImpl ?? fetch;
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 2000);
  const started = Date.now();
  try {
    const res = await fetchImpl(`${base}/v1/predict/tiles`, {
      method: "POST",
      redirect: "error",
      headers: { "Content-Type": "application/json", "X-Auxel-Service-Token": getInferenceServiceToken() ?? "" },
      body: JSON.stringify({
        childId: input.childId,
        boardId: input.boardId,
        prevTileId: input.prevTileId,
        candidateTileIds: input.candidateTileIds,
      }),
      signal: ac.signal,
    });
    if (!res.ok) {
      breaker.failure();
      return { ok: false, reason: "error" };
    }
    const body = (await res.json()) as {
      rankedTileIds?: string[];
      confidence?: number;
      modelVersion?: string;
      featureSnapshotHash?: string;
    };
    if (!Array.isArray(body.rankedTileIds) || typeof body.confidence !== "number") {
      breaker.failure();
      return { ok: false, reason: "error" };
    }
    breaker.success();
    logger.info(
      { event_type: "aac_inference", latency_ms: Date.now() - started, result: "ok" },
      "inference predict",
    );
    return {
      ok: true,
      rankedTileIds: body.rankedTileIds,
      confidence: body.confidence,
      modelVersion: body.modelVersion ?? "unknown",
      featureSnapshotHash: body.featureSnapshotHash,
    };
  } catch (err) {
    breaker.failure();
    const timeout = err instanceof Error && err.name === "AbortError";
    logger.info(
      { event_type: "aac_inference", latency_ms: Date.now() - started, result: timeout ? "timeout" : "error" },
      "inference predict failed",
    );
    return { ok: false, reason: timeout ? "timeout" : "error" };
  } finally {
    clearTimeout(timer);
  }
}

export function resetInferenceBreakerForTests(): void {
  breaker.success();
}
