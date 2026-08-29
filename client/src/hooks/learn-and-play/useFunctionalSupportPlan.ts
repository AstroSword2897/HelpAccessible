import { z } from "zod";
import { useCallback, useEffect, useState } from "react";
import {
  functionalSupportPlanSchema,
  selectFunctionalSupportContext,
  type ExplicitContextSelection,
  type FunctionalSupportContext,
  type FunctionalSupportPlan,
} from "@shared/learn-and-play/play-comm";
import { api } from "@shared/routes";
import { apiFetch } from "@/lib/apiFetch";

type ListedSupportPlan = FunctionalSupportPlan & { established: boolean };

export interface UseFunctionalSupportPlanResult {
  plans: ListedSupportPlan[];
  establishedPlans: ListedSupportPlan[];
  activeContext: FunctionalSupportContext | null;
  activePlan: ListedSupportPlan | undefined;
  selectContext: (selection: ExplicitContextSelection, context: FunctionalSupportContext) => void;
  clearContext: () => void;
  proposePlan: (plan: FunctionalSupportPlan, selection: ExplicitContextSelection) => Promise<void>;
}

/** default(false): GET always sends established; a missing key must not drop the whole list. */
const listedPlanSchema = functionalSupportPlanSchema.extend({
  established: z.boolean().default(false),
});

export function useFunctionalSupportPlan(childId: number | null): UseFunctionalSupportPlanResult {
  const [plans, setPlans] = useState<ListedSupportPlan[]>([]);
  const [establishedPlans, setEstablishedPlans] = useState<ListedSupportPlan[]>([]);
  const [activeContext, setActiveContext] = useState<FunctionalSupportContext | null>(null);

  useEffect(() => {
    if (childId == null) {
      setPlans([]);
      setEstablishedPlans([]);
      setActiveContext(null);
      return;
    }
    let cancelled = false;
    const path = api.playComm.listSupportPlans.path.replace(":childId", String(childId));
    void apiFetch<{ plans?: unknown[] }>(path, { on401: "throw" })
      .then((body) => {
        if (cancelled) return;
        const parsed = (body.plans ?? [])
          .map((row) => listedPlanSchema.safeParse(row))
          .filter((r) => r.success)
          .map((r) => r.data);
        setPlans(parsed);
        setEstablishedPlans(parsed.filter((plan) => plan.established === true));
      })
      .catch(() => {
        if (!cancelled) {
          setPlans([]);
          setEstablishedPlans([]);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [childId]);

  const selectContext = useCallback((selection: ExplicitContextSelection, context: FunctionalSupportContext) => {
    selectFunctionalSupportContext(selection);
    setActiveContext(context);
  }, []);

  const proposePlan = useCallback(
    async (plan: FunctionalSupportPlan, selection: ExplicitContextSelection) => {
      selectFunctionalSupportContext(selection);
      await apiFetch(api.playComm.writeSupportPlan.path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ selection, plan }),
        on401: "throw",
      });
    },
    [],
  );

  const activePlan = activeContext
    ? establishedPlans.find((p) => p.context === activeContext)
    : undefined;

  return {
    plans,
    establishedPlans,
    activeContext,
    activePlan,
    selectContext,
    clearContext: () => setActiveContext(null),
    proposePlan,
  };
}
