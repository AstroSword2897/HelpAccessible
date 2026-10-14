/**
 * Release manifest (S3-1; docs/v1_intel §13, §14.6): which release-controlled features a build turns
 * on, on the server and in the client bundle, and why. Compared with the approved release file so a
 * build can't ship a different feature set by accident.
 */
import {
  RELEASE_FEATURES,
  featureEnvVar,
  isProductionEnv,
  parseFlagValue,
  resolveFeature,
  type FeatureEnv,
  type FeatureResolution,
  type ReleaseFeatureId,
} from "./featureRegistry";

export interface ManifestFeature {
  id: ReleaseFeatureId;
  label: string;
  server: FeatureResolution;
  /** Absent for server-only features. */
  client?: FeatureResolution;
  /** V1 pages ship in the bundle even when disabled; see S3-1 §6 (build exclusion is undecided). */
  buildInclusion: "present";
}

export type ManifestMode = "production" | "development";

export interface ReleaseManifest {
  commit: string;
  generatedAt: string;
  /** How each side resolves unset flags: production defaults everything off. */
  mode: { server: ManifestMode; client: ManifestMode };
  features: ManifestFeature[];
  conflicts: string[];
}

export function buildReleaseManifest(args: {
  commit: string;
  generatedAt: string;
  serverEnv: FeatureEnv;
  clientEnv: FeatureEnv;
}): ReleaseManifest {
  const conflicts: string[] = [];
  const mode = {
    server: isProductionEnv(args.serverEnv, "server") ? "production" : "development",
    client: isProductionEnv(args.clientEnv, "client") ? "production" : "development",
  } as const;
  if (mode.server !== mode.client) {
    // A development bundle turns its unset client flags on, whatever the server says.
    conflicts.push(`mode: server ${mode.server} but client ${mode.client}`);
  }
  const features = RELEASE_FEATURES.map((feature): ManifestFeature => {
    const server = resolveFeature(feature.id, args.serverEnv, "server");
    const client = feature.clientEnv ? resolveFeature(feature.id, args.clientEnv, "client") : undefined;
    for (const [side, env] of [["server", args.serverEnv], ["client", args.clientEnv]] as const) {
      const name = featureEnvVar(feature, side);
      const raw = name ? env[name] : undefined;
      if (name && typeof raw === "string" && parseFlagValue(raw) === "invalid") {
        conflicts.push(`${feature.id}: invalid value for ${name} (${JSON.stringify(raw)})`);
      }
    }
    if (client && client.enabled !== server.enabled) {
      conflicts.push(`${feature.id}: server ${server.enabled ? "on" : "off"} but client ${client.enabled ? "on" : "off"}`);
    }
    return { id: feature.id, label: feature.label, server, ...(client ? { client } : {}), buildInclusion: "present" };
  });
  return { commit: args.commit, generatedAt: args.generatedAt, mode, features, conflicts };
}

/** Every difference from the approved release decisions, plus every conflict. Empty means it matches. */
export function compareWithExpected(manifest: ReleaseManifest, expected: Record<string, boolean>): string[] {
  const problems: string[] = [];
  const known = new Set<string>(manifest.features.map((f) => f.id));
  for (const key of Object.keys(expected)) {
    // A misspelt key would otherwise look like a decision while checking nothing.
    if (!known.has(key)) problems.push(`${key}: not a release-controlled feature`);
  }
  for (const feature of manifest.features) {
    if (!(feature.id in expected)) {
      problems.push(`${feature.id}: not listed in the release file`);
      continue;
    }
    const want = expected[feature.id];
    if (feature.server.enabled !== want) {
      problems.push(`${feature.id}: ${feature.server.enabled ? "enabled" : "disabled"}, but release expects ${want ? "enabled" : "disabled"}`);
    }
  }
  return [...problems, ...manifest.conflicts];
}
