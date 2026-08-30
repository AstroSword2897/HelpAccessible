import { act, renderHook, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { server } from "../../../../test/setup";
import { useFunctionalSupportPlan } from "./useFunctionalSupportPlan";

function fourResponses() {
  return [1, 2, 3, 4].map((i) => ({
    id: `r${i}`,
    label: `Response ${i}`,
    enabledModalities: ["spoken"] as const,
    partnerResponse: `Wait ${i}`,
    priority: i === 1 ? ("primary" as const) : ("secondary" as const),
  }));
}

function listedPlan(established: boolean) {
  return {
    id: "plan-1",
    childId: "1",
    context: "transition" as const,
    label: "Transition",
    selectedBy: "caregiver" as const,
    reviewedBy: [],
    reviewedAt: "2026-08-27T00:00:00.000Z",
    nextReviewAt: "2026-11-27T00:00:00.000Z",
    approvedResponses: fourResponses(),
    preventionSupports: [],
    established,
  };
}

describe("useFunctionalSupportPlan", () => {
  it("does not activate an unestablished plan for the child", async () => {
    server.use(
      http.get("/api/play-comm/support-plans/:childId", () =>
        HttpResponse.json({ childId: 1, plans: [listedPlan(false)] }, { status: 200 }),
      ),
    );

    const { result } = renderHook(() => useFunctionalSupportPlan(1));
    await waitFor(() => {
      expect(result.current.plans).toHaveLength(1);
    });

    act(() => {
      result.current.selectContext("explicit_partner_selection", "transition");
    });

    expect(result.current.activePlan).toBeUndefined();
    expect(result.current.establishedPlans).toEqual([]);
  });

  it("activates an established plan for the selected context", async () => {
    server.use(
      http.get("/api/play-comm/support-plans/:childId", () =>
        HttpResponse.json({ childId: 1, plans: [listedPlan(true)] }, { status: 200 }),
      ),
    );

    const { result } = renderHook(() => useFunctionalSupportPlan(1));
    await waitFor(() => {
      expect(result.current.plans).toHaveLength(1);
    });

    act(() => {
      result.current.selectContext("explicit_partner_selection", "transition");
    });

    expect(result.current.activePlan?.id).toBe("plan-1");
    expect(result.current.establishedPlans).toHaveLength(1);
  });
});
