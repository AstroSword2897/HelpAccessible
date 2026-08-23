import { SafetyPolicyViolation } from "./errors";

/**
 * Fields that must never appear on play-comm event schemas, tables, or payloads.
 * CI (`scripts/ci-no-play-comm-banned-fields.sh`) greps for these identifiers.
 *
 * These encode inferred engagement, compliance, severity, avoidance, cognition, or emotion —
 * permanently out of scope for play-comm (My World / Playtime communication support).
 */
export const PLAY_COMM_BANNED_FIELDS = [
  "engagementScore",
  "complianceFlag",
  "behaviorSeverity",
  "avoidanceDetected",
  "cognitiveProcessingSpeed",
  "emotionEstimate",
] as const;

export type PlayCommBannedField = (typeof PLAY_COMM_BANNED_FIELDS)[number];

/** Snake_case aliases that must also be rejected if present as object keys. */
export const PLAY_COMM_BANNED_FIELD_ALIASES = [
  "engagement_score",
  "compliance_flag",
  "behavior_severity",
  "avoidance_detected",
  "cognitive_processing_speed",
  "emotion_estimate",
] as const;

const BANNED_KEY_SET: ReadonlySet<string> = new Set([
  ...PLAY_COMM_BANNED_FIELDS,
  ...PLAY_COMM_BANNED_FIELD_ALIASES,
]);

/** Regex used by source scans and CI-aligned tests (camelCase + snake_case). */
export const PLAY_COMM_BANNED_FIELD_PATTERN =
  /\b(engagementScore|complianceFlag|behaviorSeverity|avoidanceDetected|cognitiveProcessingSpeed|emotionEstimate|engagement_score|compliance_flag|behavior_severity|avoidance_detected|cognitive_processing_speed|emotion_estimate)\b/;

export type BannedFieldHit = {
  field: string;
  path: string;
};

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value == null || typeof value !== "object") return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Deep scan: walks plain objects and arrays; reports the first banned key found.
 * Does not treat string *values* as hits (only property names).
 */
export function findBannedPlayCommField(
  value: unknown,
  path = "$",
  seen: WeakSet<object> = new WeakSet(),
): BannedFieldHit | null {
  if (value == null) return null;

  if (Array.isArray(value)) {
    if (seen.has(value)) return null;
    seen.add(value);
    for (let i = 0; i < value.length; i++) {
      const hit = findBannedPlayCommField(value[i], `${path}[${i}]`, seen);
      if (hit) return hit;
    }
    return null;
  }

  if (typeof value !== "object") return null;
  if (seen.has(value)) return null;
  seen.add(value);

  if (!isPlainObject(value) && !(value instanceof Map)) {
    // Skip class instances / Dates / etc. — only plain JSON-like trees.
    return null;
  }

  if (value instanceof Map) {
    for (const [key, nested] of value.entries()) {
      const keyStr = String(key);
      if (BANNED_KEY_SET.has(keyStr)) {
        return { field: keyStr, path: `${path}.Map(${keyStr})` };
      }
      const hit = findBannedPlayCommField(nested, `${path}.Map(${keyStr})`, seen);
      if (hit) return hit;
    }
    return null;
  }

  for (const key of Object.keys(value)) {
    if (BANNED_KEY_SET.has(key)) {
      return { field: key, path: `${path}.${key}` };
    }
    const hit = findBannedPlayCommField(value[key], `${path}.${key}`, seen);
    if (hit) return hit;
  }
  return null;
}

/** @deprecated Prefer findBannedPlayCommField — kept for call-site clarity on shallow use. */
export function objectHasBannedPlayCommField(value: unknown): PlayCommBannedField | null {
  const hit = findBannedPlayCommField(value);
  if (!hit) return null;
  if ((PLAY_COMM_BANNED_FIELDS as readonly string[]).includes(hit.field)) {
    return hit.field as PlayCommBannedField;
  }
  return null;
}

export function assertNoBannedPlayCommFields(value: unknown, label = "payload"): void {
  const hit = findBannedPlayCommField(value);
  if (hit) {
    throw new SafetyPolicyViolation(
      `${label} must not include banned field '${hit.field}' at ${hit.path}`,
    );
  }
}

/** True if source text mentions a banned identifier (for CI / unit guards). */
export function sourceTextMentionsBannedPlayCommField(source: string): boolean {
  return PLAY_COMM_BANNED_FIELD_PATTERN.test(source);
}

/**
 * Return a shallow copy of a plain object with banned keys removed (one level).
 * Prefer assert + reject at API boundaries; strip is for defensive display only.
 */
export function stripBannedPlayCommFieldsShallow<T extends Record<string, unknown>>(
  value: T,
): Omit<T, PlayCommBannedField> {
  const out: Record<string, unknown> = {};
  for (const [key, nested] of Object.entries(value)) {
    if (BANNED_KEY_SET.has(key)) continue;
    out[key] = nested;
  }
  return out as Omit<T, PlayCommBannedField>;
}

export function isPlayCommBannedFieldKey(key: string): boolean {
  return BANNED_KEY_SET.has(key);
}
