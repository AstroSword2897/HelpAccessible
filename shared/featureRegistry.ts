/**
 * Release-controlled features (S3-1; docs/v1_intel §11.3, §13). One place that says which features
 * a build may turn on, how each flag is read, and what V1.0 ships. Talk, crisis (A-1), caregiver
 * tools, BLM and the safety gate are not listed: they are always on.
 *
 * Rules, identical on server and client:
 *  - production: on only when explicitly set on; unset or invalid is off;
 *  - outside production: unset keeps the development default; invalid is off;
 *  - a feature whose parent is off is off.
 */
import { isProductionEnv as isServerProductionEnv } from "./service-auth/policy";

export type FlagValue = "on" | "off" | "unset" | "invalid";

export type ReleaseFeatureId =
  | "learnAndPlay"
  | "lapThemeResolver"
  | "lapCaregiverOverride"
  | "lapKidOnboarding"
  | "lapIllustratedWorld"
  | "lapGameFeel"
  | "assessmentAiAnalysis"
  | "ragEvidence"
  | "uiRefresh";

export interface ReleaseFeature {
  id: ReleaseFeatureId;
  label: string;
  /** Read by the server (process.env). */
  serverEnv: string;
  /** Read by the client build (import.meta.env), when the feature has a client side. */
  clientEnv?: string;
  requires?: ReleaseFeatureId;
  /** Used outside production when the variable is unset. */
  developmentDefault: boolean;
  /** Approved V1.0 decision (docs/v1_intel §13, A-2). */
  v1_0: boolean;
}

export const RELEASE_FEATURES: readonly ReleaseFeature[] = [
  {
    id: "learnAndPlay",
    label: "Playtime with Learn (My World, activities, routines)",
    serverEnv: "ENABLE_LEARN_AND_PLAY",
    clientEnv: "VITE_ENABLE_LEARN_AND_PLAY",
    // PLAY-OFF-1 (owner, 2026-12-24): off in V1 everywhere unless ENABLE_LEARN_AND_PLAY / VITE_ENABLE_LEARN_AND_PLAY is set.
    developmentDefault: false,
    v1_0: false,
  },
  { id: "lapThemeResolver", label: "Playtime theme resolver", serverEnv: "LAP_THEME_RESOLVER", requires: "learnAndPlay", developmentDefault: true, v1_0: false },
  { id: "lapCaregiverOverride", label: "Playtime caregiver theme override", serverEnv: "LAP_CAREGIVER_OVERRIDE", requires: "learnAndPlay", developmentDefault: true, v1_0: false },
  { id: "lapKidOnboarding", label: "Playtime kid onboarding (legal gate)", serverEnv: "LAP_KID_ONBOARDING", requires: "learnAndPlay", developmentDefault: false, v1_0: false },
  { id: "lapIllustratedWorld", label: "Playtime illustrated world", serverEnv: "LAP_ILLUSTRATED_WORLD", requires: "learnAndPlay", developmentDefault: false, v1_0: false },
  { id: "lapGameFeel", label: "Playtime game feel", serverEnv: "LAP_GAME_FEEL", requires: "learnAndPlay", developmentDefault: false, v1_0: false },
  {
    id: "assessmentAiAnalysis",
    label: "Assessment free text sent to OpenAI (VERIFY-4)",
    serverEnv: "ASSESSMENT_AI_ANALYSIS",
    developmentDefault: false,
    v1_0: false,
  },
  {
    // RAG evidence annotation (ADR-015, plan Part 5). Required in V1 (A-15), but switched on in the V1.0
    // manifest only once the §7.7 evaluation passes on its permitted sources; until then it is off.
    id: "ragEvidence",
    label: "Source evidence on recommendations (RAG, annotate only)",
    serverEnv: "RAG_EVIDENCE",
    clientEnv: "VITE_RAG_EVIDENCE",
    developmentDefault: false,
    v1_0: false,
  },
  {
    // UI refresh (docs/UI_REFRESH.md): intensity tiers, tokens and primitives. Visual only; off for V1.0.
    id: "uiRefresh",
    label: "UI refresh (intensity tiers and pressable components)",
    serverEnv: "ENABLE_UI_REFRESH",
    clientEnv: "VITE_ENABLE_UI_REFRESH",
    developmentDefault: true,
    v1_0: false,
  },
];

const ON = new Set(["1", "true", "yes"]);
const OFF = new Set(["0", "false", "no"]);

export function parseFlagValue(raw: string | undefined): FlagValue {
  const value = raw?.trim().toLowerCase() ?? "";
  if (value === "") return "unset";
  if (ON.has(value)) return "on";
  if (OFF.has(value)) return "off";
  return "invalid";
}

export type FeatureSide = "server" | "client";
/** Server: process.env. Client: import.meta.env (PROD is the production build flag). */
export type FeatureEnv = Record<string, string | boolean | undefined>;
export type FeatureSource = "env" | "default" | "invalid" | "parent_off";
export interface FeatureResolution {
  enabled: boolean;
  source: FeatureSource;
}

export function getReleaseFeature(id: ReleaseFeatureId): ReleaseFeature {
  const feature = RELEASE_FEATURES.find((f) => f.id === id);
  if (!feature) throw new Error(`Unknown release feature: ${id}`);
  return feature;
}

export function isProductionEnv(env: FeatureEnv, side: FeatureSide): boolean {
  // D-12: the server uses the same rule as storage, TLS and sign-off (AUXEL_ENV or NODE_ENV says production).
  return side === "client" ? env.PROD === true : isServerProductionEnv(env as Record<string, string | undefined>);
}

/** The variable a side reads; a client-only lookup of a server-only feature reads nothing. */
export function featureEnvVar(feature: ReleaseFeature, side: FeatureSide): string | undefined {
  return side === "client" ? feature.clientEnv : feature.serverEnv;
}

export function resolveFeature(id: ReleaseFeatureId, env: FeatureEnv, side: FeatureSide = "server"): FeatureResolution {
  const feature = getReleaseFeature(id);
  if (feature.requires && !resolveFeature(feature.requires, env, side).enabled) {
    return { enabled: false, source: "parent_off" };
  }
  const name = featureEnvVar(feature, side);
  const raw = name ? env[name] : undefined;
  const value = parseFlagValue(typeof raw === "string" ? raw : undefined);
  if (value === "on") return { enabled: true, source: "env" };
  if (value === "off") return { enabled: false, source: "env" };
  if (value === "invalid") return { enabled: false, source: "invalid" };
  return { enabled: isProductionEnv(env, side) ? false : feature.developmentDefault, source: "default" };
}

export function isFeatureEnabled(id: ReleaseFeatureId, env: FeatureEnv, side: FeatureSide = "server"): boolean {
  return resolveFeature(id, env, side).enabled;
}
