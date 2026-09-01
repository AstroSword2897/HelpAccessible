import { describe, expect, it } from "vitest";
import { getBehaviorPipelineMaxEvents, getBehaviorWindowLoaderMode } from "./behaviorSafetyFlags";

describe("getBehaviorPipelineMaxEvents", () => {
  it("clamps to hard min/max", () => {
    const prev = process.env.BEHAVIOR_PIPELINE_MAX_EVENTS;
    process.env.BEHAVIOR_PIPELINE_MAX_EVENTS = "10";
    expect(getBehaviorPipelineMaxEvents()).toBe(500);
    process.env.BEHAVIOR_PIPELINE_MAX_EVENTS = "999999";
    expect(getBehaviorPipelineMaxEvents()).toBe(15_000);
    if (prev === undefined) delete process.env.BEHAVIOR_PIPELINE_MAX_EVENTS;
    else process.env.BEHAVIOR_PIPELINE_MAX_EVENTS = prev;
  });

  it("defaults window loader to legacy", () => {
    const prev = process.env.BEHAVIOR_WINDOW_LOADER;
    delete process.env.BEHAVIOR_WINDOW_LOADER;
    expect(getBehaviorWindowLoaderMode()).toBe("legacy");
    if (prev !== undefined) process.env.BEHAVIOR_WINDOW_LOADER = prev;
  });
});
