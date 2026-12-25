/**
 * PLAY-OFF-1: Playtime is off by default outside production too. A test file that exercises Playtime itself turns it
 * on explicitly, the same way a developer would, and puts the environment back afterwards.
 */
import { afterAll, beforeAll, vi } from "vitest";

export function withPlaytimeOn(): void {
  beforeAll(() => {
    vi.stubEnv("ENABLE_LEARN_AND_PLAY", "1");
    vi.stubEnv("VITE_ENABLE_LEARN_AND_PLAY", "1");
  });
  afterAll(() => {
    vi.unstubAllEnvs();
  });
}
