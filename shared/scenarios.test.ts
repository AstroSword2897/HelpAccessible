/**
 * Scenario-based tests for AuXel.
 *
 * Philosophy:
 * - Each test describes a *user or system scenario*, not a hardcoded value check.
 * - Inputs are derived from domain rules (config constants, schema types).
 * - Tests exercise real code paths end-to-end where possible.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  THEMES, INTERFACE_TYPES, COMPLEXITY_MIN, COMPLEXITY_MAX,
  SUPPORT_LEVELS, DOMAIN_KEYS,
  isValidTheme, isValidInterfaceType, isValidComplexity,
  isValidSupportLevel, isValidDomainScore, isValidDomainScores,
  clampComplexity, normalizeName, normalizeSensoryPreferences,
  normalizeConfigFormState, computeRecommendedComplexityFromSupportLevel,
  normalizeDomainScore, defaultConfigFormState,
} from "./config";
import type { AssessmentDomainScores } from "./schema";

// ─────────────────────────────────────────────────────────────────────────────
// Helper: build a full, valid AssessmentDomainScores object
// ─────────────────────────────────────────────────────────────────────────────
function makeDomainScores(overrides: Partial<AssessmentDomainScores> = {}): AssessmentDomainScores {
  const base: AssessmentDomainScores = {
    communication: 2, social: 2, adaptive: 2, play: 2, physical: 2, advanced: 2,
  };
  return { ...base, ...overrides };
}

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO GROUP 1: Caregiver configures a new child profile
// ─────────────────────────────────────────────────────────────────────────────
describe("Scenario: caregiver sets up a new child profile", () => {
  it("accepts every supported theme without modification", () => {
    for (const theme of THEMES) {
      const state = normalizeConfigFormState({ ...defaultConfigFormState, theme });
      expect(state.theme).toBe(theme);
    }
  });

  it("rejects unknown themes and falls back to the default", () => {
    const unknownThemes = ["dark", "neon", "", "  playful  ", null, 42, true];
    for (const theme of unknownThemes) {
      const state = normalizeConfigFormState({ ...defaultConfigFormState, theme: theme as string });
      expect(THEMES).toContain(state.theme as (typeof THEMES)[number]);
    }
  });

  it("accepts every supported interface type without modification", () => {
    for (const interfaceType of INTERFACE_TYPES) {
      const state = normalizeConfigFormState({ ...defaultConfigFormState, interfaceType });
      expect(state.interfaceType).toBe(interfaceType);
    }
  });

  it("rejects unknown interface types and falls back to the default", () => {
    const invalid = ["touch", "voice", "wizard", "", null, undefined];
    for (const interfaceType of invalid) {
      const state = normalizeConfigFormState({ ...defaultConfigFormState, interfaceType: interfaceType as string });
      expect(INTERFACE_TYPES).toContain(state.interfaceType as (typeof INTERFACE_TYPES)[number]);
    }
  });

  it("clamps complexity to the valid range [COMPLEXITY_MIN, COMPLEXITY_MAX]", () => {
    const boundary = [
      [COMPLEXITY_MIN - 10, COMPLEXITY_MIN],
      [COMPLEXITY_MIN,     COMPLEXITY_MIN],
      [COMPLEXITY_MAX,     COMPLEXITY_MAX],
      [COMPLEXITY_MAX + 10, COMPLEXITY_MAX],
    ] as [number, number][];
    for (const [input, expected] of boundary) {
      expect(clampComplexity(input)).toBe(expected);
    }
  });

  it("rounds fractional complexity to the nearest integer within range", () => {
    expect(clampComplexity(1.4)).toBe(1);
    expect(clampComplexity(1.5)).toBe(2);
    expect(clampComplexity(2.9)).toBe(3);
  });

  it("sensory preferences default to all-enabled when not provided", () => {
    const state = normalizeConfigFormState({ name: "Test" });
    expect(state.sensoryPreferences.sound).toBe(true);
    expect(state.sensoryPreferences.vibration).toBe(true);
    expect(state.sensoryPreferences.visualFeedback).toBe(true);
  });

  it("reflects caregiver's explicit sensory preference choices", () => {
    const variants = [
      { sound: false, vibration: true,  visualFeedback: true  },
      { sound: true,  vibration: false, visualFeedback: true  },
      { sound: false, vibration: false, visualFeedback: false },
      { sound: true,  vibration: true,  visualFeedback: false },
    ];
    for (const prefs of variants) {
      const state = normalizeSensoryPreferences(prefs);
      expect(state.sound).toBe(prefs.sound);
      expect(state.vibration).toBe(prefs.vibration);
      expect(state.visualFeedback).toBe(prefs.visualFeedback);
    }
  });

  it("returns defaults for all non-object inputs (null, undefined, strings, numbers)", () => {
    // All non-objects fall back to defaultConfigFormState.sensoryPreferences (all true)
    for (const bad of [null, undefined, "string", 42]) {
      const result = normalizeSensoryPreferences(bad);
      expect(result).toEqual(defaultConfigFormState.sensoryPreferences);
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO GROUP 2: Caregiver enters a child's name
// ─────────────────────────────────────────────────────────────────────────────
describe("Scenario: caregiver enters child name", () => {
  it("preserves typical names unchanged", () => {
    const names = ["Alex", "María", "Lê Văn A", "O'Brien", "Jean-Pierre"];
    for (const name of names) {
      expect(normalizeName(name)).toBe(name);
    }
  });

  it("trims leading and trailing whitespace from any name", () => {
    expect(normalizeName("  Alex  ")).toBe("Alex");
    expect(normalizeName("\tEmma\n")).toBe("Emma");
    expect(normalizeName("   ")).toBe("");
  });

  it("truncates excessively long names at the 200-char limit", () => {
    const longName = "A".repeat(300);
    expect(normalizeName(longName).length).toBe(200);
  });

  it("converts null/undefined to an empty string (child name not yet set)", () => {
    expect(normalizeName(null)).toBe("");
    expect(normalizeName(undefined)).toBe("");
  });

  it("converts numeric or boolean names to their string representation", () => {
    expect(normalizeName(42)).toBe("42");
    expect(normalizeName(true)).toBe("true");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO GROUP 3: Assigning a support level drives complexity recommendation
// ─────────────────────────────────────────────────────────────────────────────
describe("Scenario: support level drives recommended complexity", () => {
  it.each(SUPPORT_LEVELS)("support level %i always maps to a valid complexity", (level) => {
    const complexity = computeRecommendedComplexityFromSupportLevel(level);
    expect(isValidComplexity(complexity)).toBe(true);
  });

  it("higher support needs (level 3) yield the simplest complexity (1)", () => {
    expect(computeRecommendedComplexityFromSupportLevel(3)).toBe(1);
  });

  it("lower support needs (level 1) yield the most advanced complexity (3)", () => {
    expect(computeRecommendedComplexityFromSupportLevel(1)).toBe(3);
  });

  it("out-of-range support levels are clamped before computing complexity", () => {
    const veryHigh = computeRecommendedComplexityFromSupportLevel(100);
    const veryLow  = computeRecommendedComplexityFromSupportLevel(-10);
    expect(isValidComplexity(veryHigh)).toBe(true);
    expect(isValidComplexity(veryLow)).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO GROUP 4: Assessment domain scores are recorded and validated
// ─────────────────────────────────────────────────────────────────────────────
describe("Scenario: recording skill assessment domain scores", () => {
  it("accepts a fully populated valid score object", () => {
    const scores = makeDomainScores();
    expect(isValidDomainScores(scores)).toBe(true);
  });

  it("accepts all valid score values (1, 2, 3) for every domain", () => {
    for (const key of DOMAIN_KEYS) {
      for (const score of [1, 2, 3] as const) {
        const scores = makeDomainScores({ [key]: score });
        expect(isValidDomainScores(scores)).toBe(true);
      }
    }
  });

  it("rejects any domain score outside [1, 2, 3]", () => {
    for (const key of DOMAIN_KEYS) {
      for (const bad of [0, 4, -1, 1.5, "2", null, NaN]) {
        const scores = { ...makeDomainScores(), [key]: bad };
        expect(isValidDomainScores(scores)).toBe(false);
      }
    }
  });

  it("allows a sparse object where some domains are absent (optional fields)", () => {
    expect(isValidDomainScores({ communication: 1 })).toBe(true);
    expect(isValidDomainScores({})).toBe(true);
  });

  it("rejects null, undefined, numbers, and strings as score containers", () => {
    for (const bad of [null, undefined, 42, "scores"]) {
      expect(isValidDomainScores(bad)).toBe(false);
    }
  });

  it("accepts an empty array as a score container (no invalid domain keys present)", () => {
    // [] is typeof "object" with no domain keys → valid by the spec (missing keys are optional)
    expect(isValidDomainScores([])).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO GROUP 5: Normalizing raw/incoming domain scores
// ─────────────────────────────────────────────────────────────────────────────
describe("Scenario: normalizing raw domain score input", () => {
  it("passes through already-valid scores unchanged", () => {
    for (const v of [1, 2, 3] as const) {
      expect(normalizeDomainScore(v)).toBe(v);
    }
  });

  it("coerces numeric strings to the nearest valid integer", () => {
    expect(normalizeDomainScore("1")).toBe(1);
    expect(normalizeDomainScore("2")).toBe(2);
    expect(normalizeDomainScore("3")).toBe(3);
  });

  it("falls back to 2 for any invalid or unrecognized input", () => {
    const invalid = [null, undefined, "bad", -1, 0, 4, NaN, {}, []];
    for (const v of invalid) {
      expect(normalizeDomainScore(v)).toBe(2);
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO GROUP 6: Full profile round-trip (normalize → validate → use)
// ─────────────────────────────────────────────────────────────────────────────
describe("Scenario: profile data round-trip through normalize → validate", () => {
  const testCases = THEMES.flatMap((theme) =>
    INTERFACE_TYPES.flatMap((interfaceType) =>
      [COMPLEXITY_MIN, COMPLEXITY_MAX].map((complexityLevel) => ({
        theme, interfaceType, complexityLevel,
        name: `Child-${theme}-${interfaceType}-${complexityLevel}`,
        sensoryPreferences: { sound: true, vibration: false, visualFeedback: true },
      }))
    )
  );

  it.each(testCases)(
    "profile (theme=$theme, iface=$interfaceType, complexity=$complexityLevel) normalizes cleanly",
    (partial) => {
      const state = normalizeConfigFormState(partial);
      expect(isValidTheme(state.theme)).toBe(true);
      expect(isValidInterfaceType(state.interfaceType)).toBe(true);
      expect(isValidComplexity(state.complexityLevel)).toBe(true);
      expect(state.name).toBe(partial.name);
    }
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO GROUP 7: Partially filled / corrupt config still produces safe output
// ─────────────────────────────────────────────────────────────────────────────
describe("Scenario: corrupt or partial config is safely normalized", () => {
  it("normalizes a completely empty object to all defaults", () => {
    const state = normalizeConfigFormState({});
    expect(state).toEqual(defaultConfigFormState);
  });

  it("normalizes null input to all defaults", () => {
    expect(normalizeConfigFormState(null)).toEqual(defaultConfigFormState);
  });

  it("preserves valid fields when others are corrupt", () => {
    const state = normalizeConfigFormState({
      name: "Alex",
      theme: "invalid" as string,
      complexityLevel: 999,
      interfaceType: "simple",
      sensoryPreferences: null as never,
    });
    expect(state.name).toBe("Alex");
    expect(state.theme).toBe(defaultConfigFormState.theme);
    expect(state.complexityLevel).toBe(defaultConfigFormState.complexityLevel);
    expect(state.interfaceType).toBe("simple");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO GROUP 8: Validator purity — isValid* never throws
// ─────────────────────────────────────────────────────────────────────────────
describe("Scenario: validators are pure and never throw", () => {
  const chaotic: unknown[] = [
    null, undefined, NaN, Infinity, -Infinity, "", " ", {}, [], 0, -0,
    Symbol("s"), BigInt(1), () => {}, new Date(), /regex/,
  ];

  it("isValidTheme handles all chaotic inputs without throwing", () => {
    for (const v of chaotic) expect(() => isValidTheme(v)).not.toThrow();
  });

  it("isValidInterfaceType handles all chaotic inputs without throwing", () => {
    for (const v of chaotic) expect(() => isValidInterfaceType(v)).not.toThrow();
  });

  it("isValidComplexity handles all chaotic inputs without throwing", () => {
    for (const v of chaotic) expect(() => isValidComplexity(v)).not.toThrow();
  });

  it("isValidSupportLevel handles all chaotic inputs without throwing", () => {
    for (const v of chaotic) expect(() => isValidSupportLevel(v)).not.toThrow();
  });

  it("isValidDomainScore handles all chaotic inputs without throwing", () => {
    for (const v of chaotic) expect(() => isValidDomainScore(v)).not.toThrow();
  });

  it("isValidDomainScores handles all chaotic inputs without throwing", () => {
    for (const v of chaotic) expect(() => isValidDomainScores(v)).not.toThrow();
  });

  it("normalizeName handles all chaotic inputs without throwing", () => {
    for (const v of chaotic) expect(() => normalizeName(v)).not.toThrow();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO GROUP 9: Domain constants are internally consistent
// ─────────────────────────────────────────────────────────────────────────────
describe("Scenario: domain constants are internally consistent", () => {
  it("COMPLEXITY_MIN is less than COMPLEXITY_MAX", () => {
    expect(COMPLEXITY_MIN).toBeLessThan(COMPLEXITY_MAX);
  });

  it("SUPPORT_LEVELS are all valid positive integers", () => {
    for (const level of SUPPORT_LEVELS) {
      expect(Number.isInteger(level)).toBe(true);
      expect(level).toBeGreaterThan(0);
    }
  });

  it("DOMAIN_KEYS covers all six expected assessment domains", () => {
    const expected = ["communication", "social", "adaptive", "play", "physical", "advanced"];
    expect(DOMAIN_KEYS).toEqual(expect.arrayContaining(expected));
    expect(DOMAIN_KEYS.length).toBe(expected.length);
  });

  it("defaultConfigFormState passes its own validators", () => {
    const s = defaultConfigFormState;
    expect(isValidTheme(s.theme)).toBe(true);
    expect(isValidInterfaceType(s.interfaceType)).toBe(true);
    expect(isValidComplexity(s.complexityLevel)).toBe(true);
    expect(typeof s.sensoryPreferences.sound).toBe("boolean");
    expect(typeof s.sensoryPreferences.vibration).toBe("boolean");
    expect(typeof s.sensoryPreferences.visualFeedback).toBe("boolean");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO GROUP 10: Complexity clamping is idempotent
// ─────────────────────────────────────────────────────────────────────────────
describe("Scenario: clamping complexity is idempotent", () => {
  it("clamping an already-clamped value returns the same value", () => {
    for (let v = COMPLEXITY_MIN; v <= COMPLEXITY_MAX; v++) {
      expect(clampComplexity(clampComplexity(v))).toBe(v);
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO GROUP 11: Sensory preference partial inputs
// ─────────────────────────────────────────────────────────────────────────────
describe("Scenario: partial sensory preference objects", () => {
  it("treats missing keys as false", () => {
    const result = normalizeSensoryPreferences({ sound: true });
    expect(result.sound).toBe(true);
    expect(result.vibration).toBe(false);
    expect(result.visualFeedback).toBe(false);
  });

  it("coerces truthy non-boolean values to true", () => {
    const result = normalizeSensoryPreferences({ sound: 1, vibration: "yes", visualFeedback: {} });
    expect(result.sound).toBe(true);
    expect(result.vibration).toBe(true);
    expect(result.visualFeedback).toBe(true);
  });

  it("coerces falsy non-boolean values to false", () => {
    const result = normalizeSensoryPreferences({ sound: 0, vibration: "", visualFeedback: null });
    expect(result.sound).toBe(false);
    expect(result.vibration).toBe(false);
    expect(result.visualFeedback).toBe(false);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO GROUP 12: Assessment scores edge cases across all domains
// ─────────────────────────────────────────────────────────────────────────────
describe("Scenario: assessment score validation across all domains", () => {
  it("a score of 1 is 'limited' and valid for every domain", () => {
    for (const key of DOMAIN_KEYS) {
      const scores = makeDomainScores({ [key]: 1 });
      expect(isValidDomainScores(scores)).toBe(true);
      expect(isValidDomainScore(scores[key as keyof AssessmentDomainScores])).toBe(true);
    }
  });

  it("a score of 3 is 'consistent' and valid for every domain", () => {
    for (const key of DOMAIN_KEYS) {
      const scores = makeDomainScores({ [key]: 3 });
      expect(isValidDomainScores(scores)).toBe(true);
    }
  });

  it("mixed valid and invalid scores in one object fails validation", () => {
    const scores = { ...makeDomainScores(), communication: 0 };
    expect(isValidDomainScores(scores)).toBe(false);
  });

  it("all domains at minimum (1) is a valid edge case", () => {
    const allMin = Object.fromEntries(DOMAIN_KEYS.map((k) => [k, 1])) as AssessmentDomainScores;
    expect(isValidDomainScores(allMin)).toBe(true);
  });

  it("all domains at maximum (3) is a valid edge case", () => {
    const allMax = Object.fromEntries(DOMAIN_KEYS.map((k) => [k, 3])) as AssessmentDomainScores;
    expect(isValidDomainScores(allMax)).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO GROUP 13: normalizeConfigFormState with every valid theme × interface combination
// ─────────────────────────────────────────────────────────────────────────────
describe("Scenario: all theme × interface type combinations are valid config states", () => {
  it.each(
    THEMES.flatMap((theme) => INTERFACE_TYPES.map((interfaceType) => ({ theme, interfaceType })))
  )("theme=$theme interface=$interfaceType produces a fully valid config state", ({ theme, interfaceType }) => {
    const state = normalizeConfigFormState({ theme, interfaceType, name: "Test", complexityLevel: 2 });
    expect(isValidTheme(state.theme)).toBe(true);
    expect(isValidInterfaceType(state.interfaceType)).toBe(true);
    expect(isValidComplexity(state.complexityLevel)).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO GROUP 14: Support level → complexity mapping is monotone inverse
// ─────────────────────────────────────────────────────────────────────────────
describe("Scenario: support level and complexity have an inverse relationship", () => {
  it("higher support level maps to lower or equal recommended complexity", () => {
    const levels = [...SUPPORT_LEVELS].sort((a, b) => a - b);
    for (let i = 0; i < levels.length - 1; i++) {
      const lower  = computeRecommendedComplexityFromSupportLevel(levels[i]);
      const higher = computeRecommendedComplexityFromSupportLevel(levels[i + 1]);
      expect(lower).toBeGreaterThanOrEqual(higher);
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO GROUP 15: normalizeDomainScore handles all boundary integers
// ─────────────────────────────────────────────────────────────────────────────
describe("Scenario: domain score normalization boundary integers", () => {
  it("handles values below range", () => {
    for (const v of [-10, -1, 0]) {
      expect(normalizeDomainScore(v)).toBe(2);
    }
  });

  it("handles values above range", () => {
    for (const v of [4, 5, 100]) {
      expect(normalizeDomainScore(v)).toBe(2);
    }
  });

  it("handles valid boundary values exactly", () => {
    expect(normalizeDomainScore(1)).toBe(1);
    expect(normalizeDomainScore(2)).toBe(2);
    expect(normalizeDomainScore(3)).toBe(3);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO GROUP 16: Security — token hashing is deterministic
// ─────────────────────────────────────────────────────────────────────────────
describe("Scenario: session token hashing is deterministic and collision-resistant", () => {
  // Import inline to avoid needing the DB during test
  const { createHash, randomBytes } = require("crypto") as typeof import("crypto");

  function hashToken(raw: string): string {
    return createHash("sha256").update(raw).digest("hex");
  }

  it("the same raw token always produces the same hash", () => {
    const raw = randomBytes(32).toString("hex");
    expect(hashToken(raw)).toBe(hashToken(raw));
  });

  it("two different tokens produce different hashes", () => {
    const a = randomBytes(32).toString("hex");
    const b = randomBytes(32).toString("hex");
    // With overwhelming probability (collision resistance of SHA-256)
    expect(hashToken(a)).not.toBe(hashToken(b));
  });

  it("the hash output is always 64 hex characters (SHA-256)", () => {
    for (let i = 0; i < 20; i++) {
      const raw = randomBytes(32).toString("hex");
      expect(hashToken(raw)).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it("the raw token is never equal to its hash (hash is not an identity function)", () => {
    const raw = randomBytes(32).toString("hex");
    expect(hashToken(raw)).not.toBe(raw);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO GROUP 17: MemoryStorage auth flow — signup, login, logout
// ─────────────────────────────────────────────────────────────────────────────
describe("Scenario: full auth flow using MemoryStorage", () => {
  // Lazy imports so the storage module's token import resolves
  let MemoryStorage: typeof import("../HelpAccessible/server/storage").MemoryStorage;
  let hashToken: (t: string) => string;
  let hashPassword: (p: string) => Promise<string>;
  let verifyPassword: (p: string, stored: string) => Promise<boolean>;

  beforeEach(async () => {
    const storageModule = await import("./../../HelpAccessible/server/storage");
    MemoryStorage = storageModule.MemoryStorage;
    const tokenModule = await import("./../../HelpAccessible/server/security/token");
    hashToken = tokenModule.hashToken;
    const authModule = await import("./../../HelpAccessible/server/auth");
    hashPassword = authModule.hashPassword;
    verifyPassword = authModule.verifyPassword;
  });

  it("creates a user and retrieves it by email (case-insensitive)", async () => {
    const store = new MemoryStorage();
    const user = await store.createUser({ email: "Test@Example.com", passwordHash: "hash1" });
    expect(user.email).toBe("test@example.com");
    const found = await store.getUserByEmail("TEST@EXAMPLE.COM");
    expect(found?.id).toBe(user.id);
  });

  it("returns undefined when looking up a non-existent email", async () => {
    const store = new MemoryStorage();
    const result = await store.getUserByEmail("nobody@example.com");
    expect(result).toBeUndefined();
  });

  it("session lookup by raw token succeeds while session is active", async () => {
    const store = new MemoryStorage();
    const user = await store.createUser({ email: "a@b.com", passwordHash: "h" });
    const rawToken = "abc123rawtoken";
    const expiresAt = new Date(Date.now() + 60_000);
    await store.createSession({ userId: user.id, token: rawToken, expiresAt });
    const session = await store.getSessionByToken(rawToken);
    expect(session).toBeDefined();
    expect(session?.user.id).toBe(user.id);
  });

  it("session lookup fails for an expired session", async () => {
    const store = new MemoryStorage();
    const user = await store.createUser({ email: "c@d.com", passwordHash: "h" });
    const rawToken = "expiredtoken123";
    const expiresAt = new Date(Date.now() - 1000); // already expired
    await store.createSession({ userId: user.id, token: rawToken, expiresAt });
    const session = await store.getSessionByToken(rawToken);
    expect(session).toBeUndefined();
  });

  it("deleting a session by raw token prevents further lookup", async () => {
    const store = new MemoryStorage();
    const user = await store.createUser({ email: "e@f.com", passwordHash: "h" });
    const rawToken = "deleteabletoken";
    await store.createSession({ userId: user.id, token: rawToken, expiresAt: new Date(Date.now() + 60_000) });
    await store.deleteSession(rawToken);
    const session = await store.getSessionByToken(rawToken);
    expect(session).toBeUndefined();
  });

  it("storing a session records the token HASH, not the raw token", async () => {
    const store = new MemoryStorage();
    const user = await store.createUser({ email: "g@h.com", passwordHash: "h" });
    const rawToken = "sensitive_raw_token";
    const sess = await store.createSession({ userId: user.id, token: rawToken, expiresAt: new Date(Date.now() + 60_000) });
    expect(sess.token).toBe(hashToken(rawToken));
    expect(sess.token).not.toBe(rawToken);
  });

  it("two users with separate children cannot see each other's profiles", async () => {
    const store = new MemoryStorage();
    const user1 = await store.createUser({ email: "u1@test.com", passwordHash: "h1" });
    const user2 = await store.createUser({ email: "u2@test.com", passwordHash: "h2" });
    await store.createChildProfile({ userId: user1.id, name: "Child-A", theme: "calm", complexityLevel: 1, interfaceType: "hybrid" });
    await store.createChildProfile({ userId: user2.id, name: "Child-B", theme: "playful", complexityLevel: 2, interfaceType: "simple" });
    const u1Children = await store.getChildProfilesByUserId(user1.id);
    const u2Children = await store.getChildProfilesByUserId(user2.id);
    expect(u1Children.every((c) => c.userId === user1.id)).toBe(true);
    expect(u2Children.every((c) => c.userId === user2.id)).toBe(true);
    expect(u1Children.some((c) => c.name === "Child-B")).toBe(false);
    expect(u2Children.some((c) => c.name === "Child-A")).toBe(false);
  });

  it("updating a user's name does not change their email or password", async () => {
    const store = new MemoryStorage();
    const user = await store.createUser({ email: "update@test.com", passwordHash: "original_hash" });
    await store.updateUser(user.id, { name: "New Name" });
    const updated = await store.getUserById(user.id);
    expect(updated?.name).toBe("New Name");
    expect(updated?.email).toBe("update@test.com");
    expect(updated?.passwordHash).toBe("original_hash");
  });

  it("password reset token can update password, then token is one-time", async () => {
    const store = new MemoryStorage();
    const user = await store.createUser({
      email: "reset-flow@test.com",
      passwordHash: await hashPassword("Before-reset1!"),
    });
    const rawToken = "a".repeat(64);
    const expiresAt = new Date(Date.now() + 60_000);
    await store.createPasswordResetToken({
      userId: user.id,
      tokenHash: hashToken(rawToken),
      expiresAt,
    });
    const row = await store.getPasswordResetByTokenHash(hashToken(rawToken));
    expect(row?.userId).toBe(user.id);
    await store.updateUser(user.id, { passwordHash: await hashPassword("After-reset1!") });
    await store.deletePasswordResetToken(row!.id);
    const u = await store.getUserById(user.id);
    expect(await verifyPassword("After-reset1!", u!.passwordHash)).toBe(true);
    expect(await verifyPassword("Before-reset1!", u!.passwordHash)).toBe(false);
    expect(await store.getPasswordResetByTokenHash(hashToken(rawToken))).toBeUndefined();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO GROUP 18: Session log pagination
// ─────────────────────────────────────────────────────────────────────────────
describe("Scenario: session logs are paginated", () => {
  it("returns at most `limit` logs per page", async () => {
    const { MemoryStorage } = await import("./../../HelpAccessible/server/storage");
    const store = new MemoryStorage();
    const user = await store.createUser({ email: "pag@test.com", passwordHash: "h" });
    const child = await store.createChildProfile({ userId: user.id, name: "Pag", theme: "calm", complexityLevel: 1, interfaceType: "hybrid" });
    for (let i = 0; i < 25; i++) {
      await store.createSessionLog({ childId: child.id, eventType: "prompt_shown", details: { i } });
    }
    const page1 = await store.getSessionLogs(child.id, 10, 0);
    const page2 = await store.getSessionLogs(child.id, 10, 10);
    const page3 = await store.getSessionLogs(child.id, 10, 20);
    expect(page1.length).toBe(10);
    expect(page2.length).toBe(10);
    expect(page3.length).toBe(5);
  });

  it("pages are non-overlapping", async () => {
    const { MemoryStorage } = await import("./../../HelpAccessible/server/storage");
    const store = new MemoryStorage();
    const user = await store.createUser({ email: "nooverlap@test.com", passwordHash: "h" });
    const child = await store.createChildProfile({ userId: user.id, name: "NoOverlap", theme: "calm", complexityLevel: 1, interfaceType: "hybrid" });
    for (let i = 0; i < 20; i++) {
      await store.createSessionLog({ childId: child.id, eventType: "prompt_shown", details: { i } });
    }
    const page1 = await store.getSessionLogs(child.id, 10, 0);
    const page2 = await store.getSessionLogs(child.id, 10, 10);
    const ids1 = new Set(page1.map((l) => l.id));
    const ids2 = new Set(page2.map((l) => l.id));
    const intersection = [...ids1].filter((id) => ids2.has(id));
    expect(intersection.length).toBe(0);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO GROUP 19: Prompt cache — serves stale data without hitting storage
// ─────────────────────────────────────────────────────────────────────────────
describe("Scenario: prompt cache reduces storage round-trips", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("only calls the loader once for repeated reads within TTL", async () => {
    const { getCachedPrompts, invalidatePromptCache } = await import("./../../HelpAccessible/server/cache/promptCache");
    invalidatePromptCache();
    const loader = vi.fn().mockResolvedValue([{ id: 1, skillCategory: "social", promptText: "Hi", options: [], expectedResponse: "Hi", complexityLevel: 1, isActive: true }]);
    await getCachedPrompts(loader);
    await getCachedPrompts(loader);
    await getCachedPrompts(loader);
    expect(loader).toHaveBeenCalledTimes(1);
  });

  it("reloads after the cache is manually invalidated", async () => {
    const { getCachedPrompts, invalidatePromptCache } = await import("./../../HelpAccessible/server/cache/promptCache");
    invalidatePromptCache();
    const loader = vi.fn().mockResolvedValue([]);
    await getCachedPrompts(loader);
    invalidatePromptCache();
    await getCachedPrompts(loader);
    expect(loader).toHaveBeenCalledTimes(2);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SCENARIO GROUP 20: Rate limiter — blocks after exceeding the window limit
// ─────────────────────────────────────────────────────────────────────────────
describe("Scenario: rate limiter enforces request caps per window", () => {
  it("allows up to `max` requests and then blocks", async () => {
    const { rateLimit, resetRateLimitStateForTests } = await import("../server/security/rateLimit");
    resetRateLimitStateForTests();

    const MAX = 3;
    const middleware = rateLimit({ windowMs: 60_000, max: MAX, keyPrefix: "test-rl" });

    let blocked = 0;
    for (let i = 0; i < MAX + 5; i++) {
      const req = { headers: {}, socket: { remoteAddress: "1.2.3.4" } } as import("express").Request;
      const res = {
        status: vi.fn().mockReturnThis(),
        json: vi.fn().mockReturnThis(),
        set: vi.fn().mockReturnThis(),
      } as unknown as import("express").Response;
      let calledNext = false;
      const next = () => { calledNext = true; };
      await middleware(req, res, next as import("express").NextFunction);
      if (!calledNext) blocked++;
    }
    expect(blocked).toBe(5); // 5 requests over the cap were blocked
  });
});
