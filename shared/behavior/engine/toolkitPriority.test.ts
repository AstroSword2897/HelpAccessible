/** @vitest-environment node */
/**
 * docs/behavior/TOOLKIT_PRIORITY.md: the per-intervention toolkit priority table is complete, provisional, seeded
 * exactly from the legacy rule priorities, and its approval fields can only be filled consistently.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { INTERVENTION_CATALOG } from "../interventionCatalog";
import { PATTERN_INTERVENTION_MAP } from "../interventionRules";
import {
  TOOLKIT_PRIORITY,
  toolkitOrderingStatus,
  toolkitPriorityEntrySchema,
  toolkitPriorityFingerprintInput,
  toolkitPriorityOf,
  type ToolkitPriorityEntry,
} from "./toolkitPriority";

/** The owner's 2026-12-12 decision, written out so a silent edit to the table fails here. */
const DECIDED: Record<string, number> = {
  REDUCE_TABLET_COMPLEXITY: 40,
  PRE_TRANSITION_VISUAL_SCHEDULE: 50,
  ENABLE_REGULATION_MODE: 50,
  PREPARE_QUIET_SPACE: 55,
  PAIR_ESCAPE_LOOP_WITH_REQUESTING: 70,
  LOG_ABC_WITH_CONTEXT_TAGS: 80,
  START_SHORT_LEARN_LESSON: 85,
  REVIEW_SENSORY_ENVIRONMENT: 90,
  PRACTICE_COMMUNICATION_PHRASES: 110,
  CELEBRATE_STEADY_COMMUNICATION: 200,
};

describe("toolkit priority table", () => {
  it("has exactly one entry per catalog intervention, with the decided values", () => {
    expect(Object.keys(TOOLKIT_PRIORITY).sort()).toEqual(Object.keys(INTERVENTION_CATALOG).sort());
    for (const [id, entry] of Object.entries(TOOLKIT_PRIORITY)) {
      expect(entry.priority, id).toBe(DECIDED[id]);
      expect(toolkitPriorityOf(id as keyof typeof TOOLKIT_PRIORITY), id).toBe(DECIDED[id]);
    }
  });

  it("is provisional: every entry is unconfirmed with empty approval fields, and the schema accepts each", () => {
    for (const [id, entry] of Object.entries(TOOLKIT_PRIORITY)) {
      expect(toolkitPriorityEntrySchema.safeParse(entry).success, id).toBe(true);
      expect(entry).toMatchObject({ status: "unconfirmed", approvedBy: "", approvedOn: "" });
    }
    expect(toolkitOrderingStatus()).toBe("provisional");
  });

  // V1-18: a pattern added after the blm-ruleset-9 seed had no legacy priority, so none is recorded for it; its
  // intervention keeps its existing toolkit priority.
  const ADDED_AFTER_SEED = new Set(["SUPPORT_REQUESTS_FREQUENT"]);

  it("each seed is the lowest legacy priority, and records the legacy value for every pattern that makes it eligible", () => {
    for (const [id, entry] of Object.entries(TOOLKIT_PRIORITY)) {
      const legacy = entry.seed.legacyBasePriorityByPattern;
      expect(entry.priority, id).toBe(Math.min(...Object.values(legacy)));
      const eligibleVia = Object.entries(PATTERN_INTERVENTION_MAP)
        .filter(([patternId, rules]) => !ADDED_AFTER_SEED.has(patternId) && rules.some((r) => r.interventionId === id))
        .map(([patternId]) => patternId)
        .sort();
      expect(Object.keys(legacy).sort(), id).toEqual(eligibleVia);
      expect(entry.seed).toMatchObject({ method: "lowest-legacy-basePriority", fromRulesetVersion: "blm-ruleset-9" });
    }
  });

  it("the schema refuses approved without approvedBy and approvedOn, and unconfirmed with either", () => {
    const base = TOOLKIT_PRIORITY.ENABLE_REGULATION_MODE;
    const parse = (e: Partial<ToolkitPriorityEntry>) => toolkitPriorityEntrySchema.safeParse({ ...base, ...e }).success;
    expect(parse({ status: "approved", approvedBy: "", approvedOn: "" })).toBe(false);
    expect(parse({ status: "approved", approvedBy: "Example BCBA", approvedOn: "" })).toBe(false);
    expect(parse({ status: "approved", approvedBy: "", approvedOn: "2027-01-05" })).toBe(false);
    expect(parse({ status: "approved", approvedBy: "Example BCBA", approvedOn: "05/01/2027" })).toBe(false);
    expect(parse({ status: "unconfirmed", approvedBy: "Example BCBA", approvedOn: "" })).toBe(false);
    expect(parse({ status: "unconfirmed", approvedBy: "", approvedOn: "2027-01-05" })).toBe(false);
    expect(parse({ status: "approved", approvedBy: "Example BCBA", approvedOn: "2027-01-05" })).toBe(true);
  });

  it("the ordering is approved only when every intervention's priority is approved", () => {
    const approve = (e: ToolkitPriorityEntry): ToolkitPriorityEntry => ({ ...e, status: "approved", approvedBy: "Example BCBA", approvedOn: "2027-01-05" });
    const all = Object.fromEntries(Object.entries(TOOLKIT_PRIORITY).map(([id, e]) => [id, approve(e)]));
    expect(toolkitOrderingStatus(all)).toBe("approved");
    expect(toolkitOrderingStatus({ ...all, CELEBRATE_STEADY_COMMUNICATION: TOOLKIT_PRIORITY.CELEBRATE_STEADY_COMMUNICATION })).toBe("provisional");
    const { START_SHORT_LEARN_LESSON: _missing, ...withoutOne } = all;
    expect(toolkitOrderingStatus(withoutOne)).toBe("provisional");
  });

  it("the fingerprint input is the priority numbers only (approval metadata is not behaviour)", () => {
    expect(toolkitPriorityFingerprintInput()).toEqual(
      Object.fromEntries(Object.entries(DECIDED).sort(([a], [b]) => a.localeCompare(b))),
    );
  });

  it("takes no input from source evidence (ADR-015): the module imports nothing from RAG and names no source", () => {
    const src = readFileSync(join(__dirname, "toolkitPriority.ts"), "utf8");
    const imports = src.match(/^import .* from "[^"]+";$/gm) ?? [];
    expect(imports.some((line) => /rag|evidence/i.test(line))).toBe(false);
    const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    expect(code).not.toMatch(/autism\s*speaks/i);
  });
});
