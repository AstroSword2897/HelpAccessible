import { readFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { describe, expect, it } from "vitest";
import { computeWorldState, DINO_DIG_UNLOCK_THRESHOLD, WORLD_OBJECT_CATALOG } from "./worldState";

const here = dirname(fileURLToPath(import.meta.url));

describe("world state isolation from theme/behavioral data", () => {
  it("computeWorldState takes exactly one required parameter", () => {
    expect(computeWorldState.length).toBe(1);
    const src = readFileSync(join(here, "worldState.ts"), "utf8");
    const fn = src.slice(src.indexOf("export function computeWorldState"));
    const sig = fn.slice(0, fn.indexOf("{"));
    // No default/rest param that would let a second argument sneak in unnoticed.
    expect(sig).not.toMatch(/=\s*\{/);
    expect(sig).not.toMatch(/\.\.\./);
  });

  it("computeWorldState source has no behavioral/clinical references", () => {
    const src = readFileSync(join(here, "worldState.ts"), "utf8");
    expect(src).not.toMatch(/createBehaviorEvent|behavior_events|patternIds|behaviorDataRevision/);
    expect(src).not.toMatch(/finalHelpLevel|correct\b/);
  });

  it("is deterministic: same counts in, same output out", () => {
    const a = computeWorldState({ train_station: 2, dino_dig: 0 });
    const b = computeWorldState({ train_station: 2, dino_dig: 0 });
    expect(a).toEqual(b);
  });

  it("train_station is always unlocked; dino_dig unlocks only once the threshold is met", () => {
    const below = computeWorldState({ train_station: DINO_DIG_UNLOCK_THRESHOLD - 1, dino_dig: 0 });
    expect(below.unlockedLocationIds).toEqual(["train_station"]);

    const at = computeWorldState({ train_station: DINO_DIG_UNLOCK_THRESHOLD, dino_dig: 0 });
    expect(at.unlockedLocationIds).toEqual(["train_station", "dino_dig"]);
  });

  it("unlocks objects per-location, independent of the other location's count", () => {
    const state = computeWorldState({ train_station: 1, dino_dig: 5 });
    const trainObj = WORLD_OBJECT_CATALOG.find((o) => o.locationId === "train_station" && o.threshold === 2)!;
    const dinoObj = WORLD_OBJECT_CATALOG.find((o) => o.locationId === "dino_dig" && o.threshold === 2)!;
    expect(state.unlockedObjectIds).not.toContain(trainObj.id);
    expect(state.unlockedObjectIds).toContain(dinoObj.id);
  });

  it("zero activity yields no dino_dig unlock and no objects", () => {
    const state = computeWorldState({ train_station: 0, dino_dig: 0 });
    expect(state.unlockedLocationIds).toEqual(["train_station"]);
    expect(state.unlockedObjectIds).toEqual([]);
  });
});
