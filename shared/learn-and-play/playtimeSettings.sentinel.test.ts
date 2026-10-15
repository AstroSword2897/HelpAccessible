/**
 * AU-PLAY-02 Epic 1b, R1: allowed-list sentinel contract for caregiver Playtime controls.
 *
 *   null  -> ALL allowed
 *   []    -> NOTHING allowed
 *   [..]  -> only those ids
 *
 * Applies to allowedWorldIds, allowedDomainIds and allowedCustomizationIds (AU-PLAY-05).
 * Garbage fails closed ([]).
 */
import { describe, expect, it } from "vitest";
import { DOMAIN_IDS } from "./taxonomy";
import { LAP_THEME_IDS } from "./themeRegistry";
import { CUSTOMIZATION_OPTION_IDS } from "./worldCustomization";
import {
  AAC_ALWAYS_AVAILABLE_MODALITY,
  isDomainAllowed,
  isWorldAllowed,
  normalizePlaytimeSettings,
} from "./playtimeSettings";

type Settings = ReturnType<typeof normalizePlaytimeSettings>;

const LIST_FIELDS = ["allowedWorldIds", "allowedDomainIds", "allowedCustomizationIds"] as const;
const KNOWN: Record<(typeof LIST_FIELDS)[number], readonly string[]> = {
  allowedWorldIds: LAP_THEME_IDS,
  allowedDomainIds: DOMAIN_IDS,
  allowedCustomizationIds: CUSTOMIZATION_OPTION_IDS,
};

describe("R1: normalizePlaytimeSettings allowed-list sentinel", () => {
  for (const field of LIST_FIELDS) {
    describe(field, () => {
      it(`R1: missing ${field} normalises to null (all allowed)`, () => {
        const out = normalizePlaytimeSettings({});
        expect(out[field]).toBeNull();
      });

      it(`R1: undefined ${field} normalises to null (all allowed)`, () => {
        const out = normalizePlaytimeSettings({ [field]: undefined });
        expect(out[field]).toBeNull();
      });

      it(`R1: null ${field} stays null (all allowed)`, () => {
        const out = normalizePlaytimeSettings({ [field]: null });
        expect(out[field]).toBeNull();
      });

      it(`R1: [] ${field} stays [] (nothing allowed) and is not widened to all`, () => {
        const out = normalizePlaytimeSettings({ [field]: [] });
        expect(out[field]).toEqual([]);
      });

      it(`R1: a single known id in ${field} is kept as a one-item list`, () => {
        const id = KNOWN[field][0];
        const out = normalizePlaytimeSettings({ [field]: [id] });
        expect(out[field]).toEqual([id]);
      });

      it(`R1: every known id in ${field} is kept as an explicit list (not collapsed to null)`, () => {
        const all = [...KNOWN[field]];
        const out = normalizePlaytimeSettings({ [field]: all });
        expect(out[field]).not.toBeNull();
        expect([...(out[field] as string[])].sort()).toEqual([...all].sort());
      });

      it(`R1: unknown ids in ${field} are dropped, known ones kept`, () => {
        const id = KNOWN[field][KNOWN[field].length - 1];
        const out = normalizePlaytimeSettings({ [field]: ["not_a_real_id", id, 42, null] });
        expect(out[field]).toEqual([id]);
      });

      it(`R1: a non-empty ${field} containing ONLY unknown ids fails closed to []`, () => {
        const out = normalizePlaytimeSettings({ [field]: ["moon_base", "NOT_A_DOMAIN", ""] });
        expect(out[field]).toEqual([]);
      });

      it.each([
        ["a string", "train_station"],
        ["a number", 7],
        ["an object", { train_station: true }],
        ["a boolean", true],
      ])(`R1: non-array garbage in ${field} (%s) fails closed to []`, (_label, garbage) => {
        const out = normalizePlaytimeSettings({ [field]: garbage });
        expect(out[field]).toEqual([]);
      });
    });
  }

  it("R1: the two lists are normalised independently (null worlds, [] domains)", () => {
    const out = normalizePlaytimeSettings({ allowedWorldIds: null, allowedDomainIds: [] });
    expect(out.allowedWorldIds).toBeNull();
    expect(out.allowedDomainIds).toEqual([]);
  });

  it("R1: aac_symbol always stays in allowedCommunicationModalities (invariant kept)", () => {
    expect(
      normalizePlaytimeSettings({ allowedCommunicationModalities: ["spoken"] }).allowedCommunicationModalities,
    ).toContain(AAC_ALWAYS_AVAILABLE_MODALITY);
    expect(normalizePlaytimeSettings({ allowedCommunicationModalities: [] }).allowedCommunicationModalities).toContain(
      AAC_ALWAYS_AVAILABLE_MODALITY,
    );
    expect(normalizePlaytimeSettings({}).allowedCommunicationModalities).toContain(AAC_ALWAYS_AVAILABLE_MODALITY);
    expect(
      normalizePlaytimeSettings({ allowedCommunicationModalities: "garbage" }).allowedCommunicationModalities,
    ).toContain(AAC_ALWAYS_AVAILABLE_MODALITY);
  });
});

describe("R1: isWorldAllowed / isDomainAllowed helpers", () => {
  const withLists = (worlds: unknown, domains: unknown): Settings =>
    normalizePlaytimeSettings({ allowedWorldIds: worlds, allowedDomainIds: domains });

  it("R1: null allows every known world and every known domain", () => {
    const s = withLists(null, null);
    for (const w of LAP_THEME_IDS) expect(isWorldAllowed(s, w)).toBe(true);
    for (const d of DOMAIN_IDS) expect(isDomainAllowed(s, d)).toBe(true);
  });

  it("R1: [] allows no world and no domain", () => {
    const s = withLists([], []);
    for (const w of LAP_THEME_IDS) expect(isWorldAllowed(s, w)).toBe(false);
    for (const d of DOMAIN_IDS) expect(isDomainAllowed(s, d)).toBe(false);
  });

  it("R1: a single-item list allows exactly that item (membership)", () => {
    const s = withLists(["dino_dig"], ["motor"]);
    expect(isWorldAllowed(s, "dino_dig")).toBe(true);
    expect(isWorldAllowed(s, "train_station")).toBe(false);
    expect(isDomainAllowed(s, "motor")).toBe(true);
    for (const d of DOMAIN_IDS.filter((x) => x !== "motor")) expect(isDomainAllowed(s, d)).toBe(false);
  });

  it("R1: an explicit full list allows every known id", () => {
    const s = withLists([...LAP_THEME_IDS], [...DOMAIN_IDS]);
    for (const w of LAP_THEME_IDS) expect(isWorldAllowed(s, w)).toBe(true);
    for (const d of DOMAIN_IDS) expect(isDomainAllowed(s, d)).toBe(true);
  });

  it("R1: an unknown id is never allowed by a list", () => {
    const s = withLists([...LAP_THEME_IDS], [...DOMAIN_IDS]);
    expect(isWorldAllowed(s, "moon_base" as never)).toBe(false);
    expect(isDomainAllowed(s, "astrophysics" as never)).toBe(false);
  });

  it("R1: garbage that failed closed allows nothing", () => {
    const s = withLists("train_station", { motor: true });
    for (const w of LAP_THEME_IDS) expect(isWorldAllowed(s, w)).toBe(false);
    for (const d of DOMAIN_IDS) expect(isDomainAllowed(s, d)).toBe(false);
  });
});
