import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  ASSESSMENT_DOMAIN_KEYS,
  FIXED_FORM_ITEM_COUNT,
  FIXED_FORM_ITEMS,
  itemCodeForAnswerKey,
  questionsForDomain,
} from "./fixedForm";

describe("fixedForm catalog", () => {
  it("has exactly 72 items (6×12)", () => {
    expect(FIXED_FORM_ITEMS).toHaveLength(FIXED_FORM_ITEM_COUNT);
    expect(ASSESSMENT_DOMAIN_KEYS).toHaveLength(6);
    for (const d of ASSESSMENT_DOMAIN_KEYS) {
      expect(questionsForDomain(d)).toHaveLength(12);
    }
  });

  it("uses communication.01-style codes", () => {
    expect(FIXED_FORM_ITEMS[0]?.itemCode).toBe("communication.01");
    expect(itemCodeForAnswerKey("communication", 0)).toBe("communication.01");
    expect(FIXED_FORM_ITEMS.at(-1)?.itemCode).toBe("advanced.12");
  });

  it("matches migration 064 seed item_codes 1:1", () => {
    const sql = readFileSync(
      resolve(process.cwd(), "migrations/064_assessment_item_versioning.sql"),
      "utf8",
    );
    const seeded = [...sql.matchAll(/'([a-z]+\.\d{2})'/g)].map((m) => m[1]!);
    expect(new Set(seeded).size).toBe(72);
    const catalog = new Set(FIXED_FORM_ITEMS.map((i) => i.itemCode));
    expect(new Set(seeded)).toEqual(catalog);
  });
});
