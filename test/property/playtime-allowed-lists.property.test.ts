/**
 * Property-based tests (fast-check) for AU-PLAY-02 Epic 1b R1: the allowed-list sentinel.
 *   null -> all allowed; [] -> nothing allowed; list -> only those; garbage -> [] (fail closed).
 */
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { DOMAIN_IDS } from "../../shared/learn-and-play/taxonomy";
import { LAP_THEME_IDS } from "../../shared/learn-and-play/themeRegistry";
import {
  AAC_ALWAYS_AVAILABLE_MODALITY,
  isDomainAllowed,
  isWorldAllowed,
  normalizePlaytimeSettings,
} from "../../shared/learn-and-play/playtimeSettings";

const knownWorld = fc.constantFrom(...LAP_THEME_IDS);
const knownDomain = fc.constantFrom(...DOMAIN_IDS);
const unknownString = fc
  .string()
  .filter((s) => !(LAP_THEME_IDS as readonly string[]).includes(s) && !(DOMAIN_IDS as readonly string[]).includes(s));

/** Anything a caregiver row / JSON column could plausibly contain for an allowed list. */
const rawListArb = fc.oneof(
  fc.constant(undefined),
  fc.constant(null),
  fc.array(fc.oneof(knownWorld, knownDomain, unknownString, fc.integer(), fc.constant(null)), { maxLength: 12 }),
  fc.string(),
  fc.integer(),
  fc.boolean(),
  fc.dictionary(fc.string(), fc.anything(), { maxKeys: 3 }),
);

const rawSettingsArb = fc.record(
  {
    allowedWorldIds: rawListArb,
    allowedDomainIds: rawListArb,
    allowedCommunicationModalities: fc.oneof(fc.constant(undefined), fc.array(fc.string()), fc.anything()),
    requiredSubdomainIds: fc.oneof(fc.constant(undefined), fc.array(fc.string()), fc.anything()),
    sessionDurationMinutes: fc.anything(),
    sensoryIntensity: fc.anything(),
  },
  { requiredKeys: [] },
);

function isNullOrSubset(value: unknown, known: readonly string[]): boolean {
  if (value === null) return true;
  return Array.isArray(value) && value.every((v) => typeof v === "string" && known.includes(v));
}

describe("R1 properties: allowed-list normalisation", () => {
  it("R1: never throws for arbitrary settings-shaped input", () => {
    fc.assert(
      fc.property(rawSettingsArb, (raw) => {
        expect(() => normalizePlaytimeSettings(raw)).not.toThrow();
      }),
    );
  });

  it("R1: never throws for arbitrary top-level input", () => {
    fc.assert(
      fc.property(fc.anything(), (raw) => {
        expect(() => normalizePlaytimeSettings(raw)).not.toThrow();
      }),
    );
  });

  it("R1: each allowed list is null or a subset of the known ids", () => {
    fc.assert(
      fc.property(rawSettingsArb, (raw) => {
        const out = normalizePlaytimeSettings(raw);
        expect(isNullOrSubset(out.allowedWorldIds, LAP_THEME_IDS)).toBe(true);
        expect(isNullOrSubset(out.allowedDomainIds, DOMAIN_IDS)).toBe(true);
      }),
    );
  });

  it("R1: output is null only when the input was null or missing", () => {
    fc.assert(
      fc.property(rawSettingsArb, (raw) => {
        const out = normalizePlaytimeSettings(raw);
        const r = raw as Record<string, unknown>;
        if (out.allowedWorldIds === null) expect(r.allowedWorldIds == null).toBe(true);
        if (out.allowedDomainIds === null) expect(r.allowedDomainIds == null).toBe(true);
        if (r.allowedWorldIds == null) expect(out.allowedWorldIds).toBeNull();
        if (r.allowedDomainIds == null) expect(out.allowedDomainIds).toBeNull();
      }),
    );
  });

  it("R1: known ids in an input array are all retained", () => {
    fc.assert(
      fc.property(
        fc.array(fc.oneof(knownWorld, unknownString), { maxLength: 8 }),
        fc.array(fc.oneof(knownDomain, unknownString), { maxLength: 12 }),
        (worlds, domains) => {
          const out = normalizePlaytimeSettings({ allowedWorldIds: worlds, allowedDomainIds: domains });
          for (const w of worlds) {
            if ((LAP_THEME_IDS as readonly string[]).includes(w)) expect(out.allowedWorldIds).toContain(w);
          }
          for (const d of domains) {
            if ((DOMAIN_IDS as readonly string[]).includes(d)) expect(out.allowedDomainIds).toContain(d);
          }
        },
      ),
    );
  });

  it("R1: a non-empty array of only unknown ids fails closed to []", () => {
    fc.assert(
      fc.property(fc.array(unknownString, { minLength: 1, maxLength: 6 }), (garbage) => {
        const out = normalizePlaytimeSettings({ allowedWorldIds: garbage, allowedDomainIds: garbage });
        expect(out.allowedWorldIds).toEqual([]);
        expect(out.allowedDomainIds).toEqual([]);
      }),
    );
  });

  it("R1: non-array, non-null garbage fails closed to []", () => {
    const garbageArb = fc.oneof(
      fc.string(),
      fc.integer(),
      fc.double(),
      fc.boolean(),
      fc.dictionary(fc.string(), fc.anything(), { maxKeys: 3 }),
    );
    fc.assert(
      fc.property(garbageArb, (garbage) => {
        const out = normalizePlaytimeSettings({ allowedWorldIds: garbage, allowedDomainIds: garbage });
        expect(out.allowedWorldIds).toEqual([]);
        expect(out.allowedDomainIds).toEqual([]);
      }),
    );
  });

  it("R1: normalisation is idempotent", () => {
    fc.assert(
      fc.property(rawSettingsArb, (raw) => {
        const once = normalizePlaytimeSettings(raw);
        const twice = normalizePlaytimeSettings(once);
        expect(twice).toEqual(once);
      }),
    );
  });

  it("R1: aac_symbol is always an allowed communication modality", () => {
    fc.assert(
      fc.property(rawSettingsArb, (raw) => {
        expect(normalizePlaytimeSettings(raw).allowedCommunicationModalities).toContain(
          AAC_ALWAYS_AVAILABLE_MODALITY,
        );
      }),
    );
  });
});

describe("R1 properties: isWorldAllowed / isDomainAllowed agree with the sentinel", () => {
  it("R1: null allows every known id", () => {
    const s = normalizePlaytimeSettings({ allowedWorldIds: null, allowedDomainIds: null });
    fc.assert(
      fc.property(knownWorld, knownDomain, (w, d) => {
        expect(isWorldAllowed(s, w)).toBe(true);
        expect(isDomainAllowed(s, d)).toBe(true);
      }),
    );
  });

  it("R1: [] allows no known id", () => {
    const s = normalizePlaytimeSettings({ allowedWorldIds: [], allowedDomainIds: [] });
    fc.assert(
      fc.property(knownWorld, knownDomain, (w, d) => {
        expect(isWorldAllowed(s, w)).toBe(false);
        expect(isDomainAllowed(s, d)).toBe(false);
      }),
    );
  });

  it("R1: a list allows exactly its members", () => {
    fc.assert(
      fc.property(
        fc.subarray([...LAP_THEME_IDS]),
        fc.subarray([...DOMAIN_IDS]),
        knownWorld,
        knownDomain,
        (worlds, domains, w, d) => {
          const s = normalizePlaytimeSettings({ allowedWorldIds: worlds, allowedDomainIds: domains });
          expect(isWorldAllowed(s, w)).toBe(worlds.includes(w));
          expect(isDomainAllowed(s, d)).toBe(domains.includes(d));
        },
      ),
    );
  });

  it("R1: helpers agree with the normalised list for arbitrary raw input", () => {
    fc.assert(
      fc.property(rawSettingsArb, knownWorld, knownDomain, (raw, w, d) => {
        const s = normalizePlaytimeSettings(raw);
        const expectWorld = s.allowedWorldIds === null || (s.allowedWorldIds as string[]).includes(w);
        const expectDomain = s.allowedDomainIds === null || (s.allowedDomainIds as string[]).includes(d);
        expect(isWorldAllowed(s, w)).toBe(expectWorld);
        expect(isDomainAllowed(s, d)).toBe(expectDomain);
      }),
    );
  });
});
