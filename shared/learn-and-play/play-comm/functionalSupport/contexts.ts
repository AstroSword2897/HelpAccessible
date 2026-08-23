import type { CommunicationModality } from "../types";

export type FunctionalSupportContext =
  | "transition"
  | "work_demand"
  | "waiting"
  | "sensory_environment"
  | "peer_interaction"
  | "hygiene"
  | "meal"
  | "community"
  | "custom";

export const FUNCTIONAL_SUPPORT_CONTEXTS = [
  "transition",
  "work_demand",
  "waiting",
  "sensory_environment",
  "peer_interaction",
  "hygiene",
  "meal",
  "community",
  "custom",
] as const satisfies readonly FunctionalSupportContext[];

export function isFunctionalSupportContext(value: string): value is FunctionalSupportContext {
  return (FUNCTIONAL_SUPPORT_CONTEXTS as readonly string[]).includes(value);
}

/** Modalities allowed on a plan response — all remain valid; this lists enabled ones. */
export type PlanResponseModality = CommunicationModality | "direct_touch";
