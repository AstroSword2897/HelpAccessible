import { describe, expect, it } from "vitest";
import { buildReleaseManifest, compareWithExpected } from "./releaseManifest";
import { RELEASE_FEATURES } from "./featureRegistry";

const v1Expected = Object.fromEntries(RELEASE_FEATURES.map((f) => [f.id, f.v1_0]));
const base = { commit: "abc1234", generatedAt: "2026-10-10T00:00:00.000Z" };

describe("release manifest (S3-1)", () => {
  it("a production configuration with nothing set matches V1.0", () => {
    const manifest = buildReleaseManifest({ ...base, serverEnv: { NODE_ENV: "production" }, clientEnv: { PROD: true } });

    expect(manifest.features.every((f) => !f.server.enabled)).toBe(true);
    expect(compareWithExpected(manifest, v1Expected)).toEqual([]);
  });

  it("fails when a feature is on that V1.0 has off", () => {
    const manifest = buildReleaseManifest({
      ...base,
      serverEnv: { NODE_ENV: "production", ENABLE_LEARN_AND_PLAY: "1" },
      clientEnv: { PROD: true, VITE_ENABLE_LEARN_AND_PLAY: "1" },
    });

    expect(compareWithExpected(manifest, v1Expected)).toEqual(["learnAndPlay: enabled, but release expects disabled"]);
  });

  it("reports server and client disagreeing as a conflict", () => {
    const manifest = buildReleaseManifest({
      ...base,
      serverEnv: { NODE_ENV: "production" },
      clientEnv: { PROD: true, VITE_ENABLE_LEARN_AND_PLAY: "1" },
    });

    expect(manifest.conflicts).toContain("learnAndPlay: server off but client on");
    expect(compareWithExpected(manifest, v1Expected)).toContain("learnAndPlay: server off but client on");
  });

  it("reports an invalid value as a conflict", () => {
    const manifest = buildReleaseManifest({
      ...base,
      serverEnv: { NODE_ENV: "production", ENABLE_LEARN_AND_PLAY: "maybe" },
      clientEnv: { PROD: true },
    });

    expect(manifest.conflicts).toContain('learnAndPlay: invalid value for ENABLE_LEARN_AND_PLAY ("maybe")');
  });

  it("a feature missing from the expected file is a mismatch", () => {
    const manifest = buildReleaseManifest({ ...base, serverEnv: { NODE_ENV: "production" }, clientEnv: { PROD: true } });
    const { learnAndPlay: _omitted, ...partial } = v1Expected;

    expect(compareWithExpected(manifest, partial)).toEqual(["learnAndPlay: not listed in the release file"]);
  });
});
