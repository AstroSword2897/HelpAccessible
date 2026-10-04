/**
 * Property-based tests (fast-check) for caregiver Playtime settings normalisation.
 * Persisted rows are untrusted (older schemas, manual edits, partial writes), so
 * normalizePlaytimeSettings must hold its invariants for ANY input, not just well-formed rows.
 */
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  AAC_ALWAYS_AVAILABLE_MODALITY,
  ALL_COMMUNICATION_MODALITIES,
  normalizePlaytimeSettings,
} from "../../shared/learn-and-play/playtimeSettings";
import { DOMAIN_IDS } from "../../shared/learn-and-play/taxonomy";
import { LAP_THEME_IDS } from "../../shared/learn-and-play/themeRegistry";

/** Mix of valid ids, near-misses and junk, so filtering is actually exercised. */
const idArb = (valid: readonly string[]) =>
  fc.oneof(fc.constantFrom(...valid), fc.string(), fc.integer(), fc.constant(null));

const rawSettingsArb = fc.oneof(
  fc.anything(),
  fc.record(
    {
      allowedWorldIds: fc.oneof(fc.array(idArb(LAP_THEME_IDS)), fc.anything()),
      allowedDomainIds: fc.oneof(fc.array(idArb(DOMAIN_IDS)), fc.anything()),
      sessionDurationMinutes: fc.oneof(fc.double(), fc.integer(), fc.constant(null), fc.string()),
      sensoryIntensity: fc.oneof(fc.constantFrom("calm", "standard", "high"), fc.string()),
      reducedMotion: fc.anything(),
      soundEnabled: fc.anything(),
      allowedCommunicationModalities: fc.oneof(fc.array(idArb(ALL_COMMUNICATION_MODALITIES)), fc.anything()),
      requiredSubdomainIds: fc.oneof(fc.array(fc.anything()), fc.anything()),
    },
    { requiredKeys: [] },
  ),
);

describe("normalizePlaytimeSettings properties", () => {
  it("never throws on arbitrary input", () => {
    fc.assert(fc.property(rawSettingsArb, (raw) => {
      normalizePlaytimeSettings(raw);
    }));
  });

  it("always keeps AAC available (Talk must never be removable by a caregiver list)", () => {
    fc.assert(fc.property(rawSettingsArb, (raw) => {
      expect(normalizePlaytimeSettings(raw).allowedCommunicationModalities).toContain(
        AAC_ALWAYS_AVAILABLE_MODALITY,
      );
    }));
  });

  it("only ever outputs known world, domain and modality ids", () => {
    fc.assert(fc.property(rawSettingsArb, (raw) => {
      const s = normalizePlaytimeSettings(raw);
      // Allowed-list contract (AU-PLAY-02 1b): null = all allowed; otherwise only known ids.
      for (const id of s.allowedWorldIds ?? []) expect(LAP_THEME_IDS).toContain(id);
      for (const id of s.allowedDomainIds ?? []) expect(DOMAIN_IDS).toContain(id);
      for (const m of s.allowedCommunicationModalities) expect(ALL_COMMUNICATION_MODALITIES).toContain(m);
    }));
  });

  it("produces a valid session length: null or a positive integer", () => {
    fc.assert(fc.property(rawSettingsArb, (raw) => {
      const d = normalizePlaytimeSettings(raw).sessionDurationMinutes;
      if (d !== null) {
        expect(Number.isInteger(d)).toBe(true);
        expect(d).toBeGreaterThanOrEqual(1);
      }
    }));
  });

  it("is idempotent: normalising twice changes nothing", () => {
    fc.assert(fc.property(rawSettingsArb, (raw) => {
      const once = normalizePlaytimeSettings(raw);
      expect(normalizePlaytimeSettings(once)).toEqual(once);
    }));
  });
});
