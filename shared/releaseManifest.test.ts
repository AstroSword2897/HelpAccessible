import { describe, expect, it } from "vitest";
import { buildReleaseManifest, compareWithExpected } from "./releaseManifest";
import { RELEASE_FEATURES } from "./featureRegistry";

const v1Expected = Object.fromEntries(RELEASE_FEATURES.map((f) => [f.id, f.v1_0]));
const base = { commit: "abc1234", generatedAt: "2026-10-10T00:00:00.000Z" };
// The V1.0 deployment's flags (docs/backlog/V1-REQ-1-ai-analysis-rag-mail-required.md); the CI manifest steps use the same.
const V1_SERVER_ENV = { NODE_ENV: "production", ASSESSMENT_AI_ANALYSIS: "1", RAG_EVIDENCE: "1" };
const V1_CLIENT_ENV = { PROD: true, VITE_RAG_EVIDENCE: "1" };

describe("release manifest (S3-1)", () => {
  it("the V1.0 release configuration (A-17, A-18 flags set) matches V1.0", () => {
    const manifest = buildReleaseManifest({ ...base, serverEnv: V1_SERVER_ENV, clientEnv: V1_CLIENT_ENV });

    expect(compareWithExpected(manifest, v1Expected)).toEqual([]);
  });

  it("a production configuration with nothing set does not match V1.0, and names the two required features", () => {
    const manifest = buildReleaseManifest({ ...base, serverEnv: { NODE_ENV: "production" }, clientEnv: { PROD: true } });

    expect(manifest.features.every((f) => !f.server.enabled)).toBe(true);
    expect(compareWithExpected(manifest, v1Expected)).toEqual([
      "assessmentAiAnalysis: disabled, but release expects enabled",
      "ragEvidence: disabled, but release expects enabled",
    ]);
  });

  it("fails when a feature is on that V1.0 has off", () => {
    const manifest = buildReleaseManifest({
      ...base,
      serverEnv: { ...V1_SERVER_ENV, ENABLE_LEARN_AND_PLAY: "1" },
      clientEnv: { ...V1_CLIENT_ENV, VITE_ENABLE_LEARN_AND_PLAY: "1" },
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
    const manifest = buildReleaseManifest({ ...base, serverEnv: V1_SERVER_ENV, clientEnv: V1_CLIENT_ENV });
    const { learnAndPlay: _omitted, ...partial } = v1Expected;

    expect(compareWithExpected(manifest, partial)).toEqual(["learnAndPlay: not listed in the release file"]);
  });

  // Review of PR #225: a misspelt key ("learnAndPlai") was ignored, so the file could look
  // complete while checking nothing for that feature.
  it("a key in the release file that isn't a release-controlled feature is a mismatch", () => {
    const manifest = buildReleaseManifest({ ...base, serverEnv: V1_SERVER_ENV, clientEnv: V1_CLIENT_ENV });

    expect(compareWithExpected(manifest, { ...v1Expected, learnAndPlai: false })).toEqual([
      "learnAndPlai: not a release-controlled feature",
    ]);
  });

  it("records the mode each side resolved in", () => {
    const prod = buildReleaseManifest({ ...base, serverEnv: { NODE_ENV: "production" }, clientEnv: { PROD: true } });
    expect(prod.mode).toEqual({ server: "production", client: "production" });

    const dev = buildReleaseManifest({ ...base, serverEnv: {}, clientEnv: {} });
    expect(dev.mode).toEqual({ server: "development", client: "development" });
  });

  it("a production server with a development client bundle is a conflict", () => {
    const manifest = buildReleaseManifest({ ...base, serverEnv: { NODE_ENV: "production" }, clientEnv: { PROD: false } });

    expect(manifest.conflicts).toContain("mode: server production but client development");
  });
});
