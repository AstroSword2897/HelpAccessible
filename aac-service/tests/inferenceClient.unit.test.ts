import { afterEach, describe, expect, it, vi } from "vitest";
import { predictTiles, resetInferenceBreakerForTests } from "../src/inferenceClient";

describe("inference client", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    resetInferenceBreakerForTests();
  });

  it("presents the inference service token on every predict call", async () => {
    vi.stubEnv("AAC_INFERENCE_ENABLED", "true");
    vi.stubEnv("INFERENCE_SERVICE_URL", "http://inference.test");
    vi.stubEnv("INFERENCE_SERVICE_TOKEN", "inference-token-0123456789");
    let sent: Record<string, string> = {};
    const fetchImpl = (async (_url: string, init?: RequestInit) => {
      sent = init?.headers as Record<string, string>;
      return new Response(JSON.stringify({ rankedTileIds: ["a"], confidence: 0.5, modelVersion: "m" }), { status: 200 });
    }) as typeof fetch;
    const result = await predictTiles({ childId: 1, boardId: "b", candidateTileIds: ["a"], fetchImpl });
    expect(result.ok).toBe(true);
    expect(sent["X-Auxel-Service-Token"]).toBe("inference-token-0123456789");
  });
});
