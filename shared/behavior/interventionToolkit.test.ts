/**
 * The catalog, the toolkit priority table, the strategy map and the strategy registry are keyed by the same
 * intervention ids (docs/behavior/TOOLKIT_PRIORITY.md §4). These tests fail if one of them gains, loses or
 * re-files an intervention without the others.
 */
import { describe, expect, it } from "vitest";
import { INTERVENTION_CATALOG, interventionIdSchema } from "./interventionCatalog";
import { TOOLKIT_PRIORITY } from "./engine/toolkitPriority";
import { INTERVENTION_STRATEGY_MAP, NON_INSTRUCTIONAL_DISPLAY_ACTION_IDS } from "../instructional-safety/strategyMaps";
import { STRATEGY_REGISTRY } from "../instructional-safety/strategyRegistry";

const catalogIds = [...interventionIdSchema.options].sort();
const interventionIdSet = new Set<string>(catalogIds);

describe("intervention ↔ toolkit definitions", () => {
  it("catalog, toolkit priority table and strategy map list exactly the same interventions", () => {
    expect(Object.keys(INTERVENTION_CATALOG).sort()).toEqual(catalogIds);
    expect(Object.keys(TOOLKIT_PRIORITY).sort()).toEqual(catalogIds);
    expect(Object.keys(INTERVENTION_STRATEGY_MAP).sort()).toEqual(catalogIds);
  });

  it("each mapped intervention is listed in its own strategy's registry row and in no other row", () => {
    for (const id of catalogIds) {
      const strategy = INTERVENTION_STRATEGY_MAP[id];
      const rowsListingIt = STRATEGY_REGISTRY.filter((row) => row.sourceIds.includes(id)).map((row) => row.strategyId);
      if (strategy === null) {
        expect(rowsListingIt, id).toEqual([]);
      } else {
        expect(rowsListingIt, id).toEqual([strategy]);
      }
    }
  });

  it("every intervention the registry names is a catalog intervention mapped to that row's strategy", () => {
    for (const row of STRATEGY_REGISTRY) {
      for (const sourceId of row.sourceIds.filter((s) => /^[A-Z_]+$/.test(s))) {
        expect(interventionIdSet.has(sourceId), `${row.strategyId} lists ${sourceId}`).toBe(true);
        expect(INTERVENTION_STRATEGY_MAP[sourceId], sourceId).toBe(row.strategyId);
      }
    }
  });

  it("only the display-only logging aid has no strategy", () => {
    const unmapped = catalogIds.filter((id) => INTERVENTION_STRATEGY_MAP[id] === null);
    expect(unmapped).toEqual(["LOG_ABC_WITH_CONTEXT_TAGS"]);
    expect(unmapped.every((id) => NON_INSTRUCTIONAL_DISPLAY_ACTION_IDS.has(id))).toBe(true);
  });

  it("the registry carries no priority: importance stays per intervention in toolkitPriority.ts", () => {
    for (const row of STRATEGY_REGISTRY) {
      expect(Object.keys(row).filter((k) => /priority/i.test(k)), row.strategyId).toEqual([]);
    }
    // Why a per-strategy priority could not hold the table: one strategy covers interventions with different priorities.
    const prioritiesByStrategy = new Map<string, Set<number>>();
    for (const id of catalogIds) {
      const strategy = INTERVENTION_STRATEGY_MAP[id];
      if (strategy === null) continue;
      const set = prioritiesByStrategy.get(strategy) ?? new Set<number>();
      prioritiesByStrategy.set(strategy, new Set([...set, TOOLKIT_PRIORITY[id as keyof typeof TOOLKIT_PRIORITY].priority]));
    }
    expect(prioritiesByStrategy.get("break_offer")).toEqual(new Set([50, 55]));
    expect(prioritiesByStrategy.get("sensory_reduction")).toEqual(new Set([40, 90]));
  });
});
