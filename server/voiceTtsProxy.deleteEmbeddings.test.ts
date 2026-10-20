/** @vitest-environment node */
/**
 * S3-4 audit (voice-service findings 2 and 6): the embedding delete call has its own deadline and is
 * actually cancelled when it passes, and a timeout is reported as a timeout, not as a generic failure.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deleteVoiceEmbeddings } from "./voiceTtsProxy";

const ITEM = [{ kind: "enrollment" as const, itemId: "d".repeat(64) }];

beforeEach(() => {
  vi.stubEnv("VOICE_TTS_SERVICE_URL", "http://voice.internal.test");
  vi.stubEnv("VOICE_SERVICE_TOKEN", "a-long-enough-service-token");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("deleteVoiceEmbeddings deadline (S3-4)", () => {
  it("aborts a call that does not answer in time and says it timed out", async () => {
    let aborted = false;
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (_url: string, init: RequestInit) =>
          new Promise((_, reject) => {
            init.signal?.addEventListener("abort", () => {
              aborted = true;
              reject(init.signal?.reason);
            });
          }),
      ),
    );

    await expect(deleteVoiceEmbeddings(ITEM, { timeoutMs: 30 })).rejects.toThrow(/timed out/);
    expect(aborted).toBe(true);
  });

  it("sends the service token and succeeds on 200", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ deleted: 1, missing: 0 }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(deleteVoiceEmbeddings(ITEM)).resolves.toBeUndefined();
    const init = fetchMock.mock.calls[0][1] as RequestInit;
    expect((init.headers as Record<string, string>)["x-auxel-service-token"]).toBe("a-long-enough-service-token");
    expect(init.signal).toBeDefined();
  });

  it("fails on a non-2xx answer", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("no", { status: 401 })));
    await expect(deleteVoiceEmbeddings(ITEM)).rejects.toThrow(/401/);
  });
});
