import { describe, expect, it, vi } from "vitest";
import { applyInterventionAdaptiveEffects } from "./adaptiveBridge";

describe("applyInterventionAdaptiveEffects", () => {
  it("lowers complexity and reconciles baseline for REDUCE_TABLET_COMPLEXITY", async () => {
    const storage = {
      getChildProfile: vi.fn().mockResolvedValue({ id: 1, complexityLevel: 3 }),
      updateChildProfile: vi.fn().mockResolvedValue({ id: 1, complexityLevel: 2 }),
    };
    const reconcileAdaptiveBaseline = vi.fn().mockResolvedValue(undefined);
    const applyAdaptiveEvent = vi.fn();

    const result = await applyInterventionAdaptiveEffects(storage, 1, "REDUCE_TABLET_COMPLEXITY", {
      reconcileAdaptiveBaseline,
      applyAdaptiveEvent,
    });

    expect(result.applied).toBe(true);
    expect(storage.updateChildProfile).toHaveBeenCalledWith(1, { complexityLevel: 2 });
    expect(reconcileAdaptiveBaseline).toHaveBeenCalledWith(storage, 1);
  });

  it("records stability signal for ENABLE_REGULATION_MODE", async () => {
    const storage = {
      getChildProfile: vi.fn(),
      updateChildProfile: vi.fn(),
    };
    const applyAdaptiveEvent = vi.fn().mockResolvedValue(undefined);

    const result = await applyInterventionAdaptiveEffects(storage, 1, "ENABLE_REGULATION_MODE", {
      reconcileAdaptiveBaseline: vi.fn(),
      applyAdaptiveEvent,
    });

    expect(result.applied).toBe(true);
    expect(applyAdaptiveEvent).toHaveBeenCalledWith(
      storage,
      expect.objectContaining({
        eventType: "STABILITY_SIGNAL_RECORDED",
        origin: "caregiver",
      }),
    );
  });
});
