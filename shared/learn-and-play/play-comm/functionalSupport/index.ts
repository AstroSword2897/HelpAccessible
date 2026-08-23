export { FUNCTIONAL_SUPPORT_CONTEXTS, isFunctionalSupportContext } from "./contexts";
export type { FunctionalSupportContext, PlanResponseModality } from "./contexts";

export {
  functionalSupportPlanSchema,
  functionalSupportResponseSchema,
} from "./planSchema";
export type { FunctionalSupportPlan, FunctionalSupportResponse } from "./planSchema";

export {
  assertExplicitContextSelection,
  selectFunctionalSupportContext,
} from "./selectContext";
export type { ExplicitContextSelection } from "./selectContext";

export {
  DEFAULT_FAST_SUPPORT_TRAY,
  defaultFastSupportTray,
} from "./defaults";
export type { DefaultSupportResponseId, DefaultSupportTrayItem } from "./defaults";
