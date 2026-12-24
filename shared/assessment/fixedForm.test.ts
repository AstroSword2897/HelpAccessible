import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  ASSESSMENT_DOMAIN_KEYS,
  FIXED_FORM_ITEM_COUNT,
  FIXED_FORM_ITEMS,
  FIXED_FORM_VERSION,
  itemCodeForAnswerKey,
  itemsForDomain,
  questionsForDomain,
} from "./fixedForm";

describe("fixedForm catalog", () => {
  it("has exactly 72 items (6×12)", () => {
    expect(FIXED_FORM_ITEMS).toHaveLength(FIXED_FORM_ITEM_COUNT);
    expect(ASSESSMENT_DOMAIN_KEYS).toHaveLength(6);
    for (const d of ASSESSMENT_DOMAIN_KEYS) {
      expect(questionsForDomain(d)).toHaveLength(12);
      expect(itemsForDomain(d).map((i) => i.indexInDomain)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    }
  });

  it("uses communication.01-style codes", () => {
    expect(FIXED_FORM_ITEMS[0]?.itemCode).toBe("communication.01");
    expect(itemCodeForAnswerKey("communication", 0)).toBe("communication.01");
    expect(FIXED_FORM_ITEMS.at(-1)?.itemCode).toBe("advanced.12");
  });

  it("is version 2 of the item bank", () => {
    expect(FIXED_FORM_VERSION).toBe(2);
  });
});

// docs/assessment/SKILL_CHECK_V2.md "Checks enforced by tests".
describe("skill check v2 question rules", () => {
  it("has unique question texts", () => {
    const texts = FIXED_FORM_ITEMS.map((i) => i.text.toLowerCase());
    expect(new Set(texts).size).toBe(texts.length);
  });

  it("asks one thing per question, without eye contact or deficit wording", () => {
    for (const item of FIXED_FORM_ITEMS) {
      expect(item.text, item.itemCode).not.toMatch(/\band\/or\b|eye contact|appropriately|meltdown|excessive/i);
      expect(item.text, item.itemCode).toMatch(/\?$/);
      // Rendered after "In the past month, does your child…", so it starts lower-case with a verb.
      expect(item.text, item.itemCode).toMatch(/^[a-z]/);
    }
  });

  it("gives every item an example field and an anchor age from 0 to 72 months with its source", () => {
    for (const item of FIXED_FORM_ITEMS) {
      expect(typeof item.example, item.itemCode).toBe("string");
      expect(item.minAgeMonths, item.itemCode).toBeGreaterThanOrEqual(0);
      expect(item.minAgeMonths, item.itemCode).toBeLessThanOrEqual(72);
      expect(["cdc", "team"], item.itemCode).toContain(item.ageSource);
    }
  });

  it("matches the item table in docs/assessment/SKILL_CHECK_V2.md row for row", () => {
    const doc = readFileSync(resolve(process.cwd(), "docs/assessment/SKILL_CHECK_V2.md"), "utf8");
    const rows = doc
      .split("\n")
      .filter((l) => /^\| [a-z]+\.\d{2} \|/.test(l))
      .map((l) => l.split("|").slice(1, -1).map((c) => c.trim()));
    expect(rows).toHaveLength(72);
    for (const [code, text, example, age, source] of rows) {
      const item = FIXED_FORM_ITEMS.find((i) => i.itemCode === code);
      expect(item, code).toBeDefined();
      expect(item!.text, code).toBe(text);
      expect(item!.example, code).toBe(example);
      expect(String(item!.minAgeMonths), code).toBe(age);
      expect(item!.ageSource === "team" ? "team" : `CDC ${item!.minAgeMonths} mo`, code).toBe(source);
    }
  });
});

describe("item bank seeds", () => {
  it("matches migration 064 seed item_codes 1:1 (v1 rows keep their codes)", () => {
    const sql = readFileSync(
      resolve(process.cwd(), "migrations/064_assessment_item_versioning.sql"),
      "utf8",
    );
    const seeded = [...sql.matchAll(/'([a-z]+\.\d{2})'/g)].map((m) => m[1]!);
    expect(new Set(seeded).size).toBe(72);
    const catalog = new Set(FIXED_FORM_ITEMS.map((i) => i.itemCode));
    expect(new Set(seeded)).toEqual(catalog);
  });

  it("seeds every v2 item in migration 089 with the catalog text, version 2, provisional", () => {
    const sql = readFileSync(resolve(process.cwd(), "migrations/089_skill_check_v2.sql"), "utf8");
    const rows = [
      ...sql.matchAll(
        /\(\s*'([a-z]+_\d{2}_v2)',\s*'((?:[^']|'')*)',\s*'([a-z]+)',\s*'([a-z]+\.\d{2})',\s*2,\s*'rasch_pcm',[^\n]*?'provisional'/g,
      ),
    ];
    expect(rows).toHaveLength(72);
    for (const item of FIXED_FORM_ITEMS) {
      const row = rows.find((r) => r[4] === item.itemCode);
      expect(row, item.itemCode).toBeDefined();
      expect(row![1]).toBe(`${item.itemCode.replace(".", "_")}_v2`);
      expect(row![2]!.replace(/''/g, "'"), item.itemCode).toBe(item.text);
      expect(row![3]).toBe(item.domain);
    }
    // v1 is retired, not deleted: rows already referenced by answers must keep their text.
    expect(sql).toMatch(/SET status = 'retired', retired_at = NOW\(\)\s+WHERE version = 1/);
  });
});
