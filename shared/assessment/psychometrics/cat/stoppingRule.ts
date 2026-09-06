/**
 * CAT stopping rule: SE <= 0.35 OR items >= 40; minimum 8 items; bank-exhausted status.
 */

export const CAT_SE_THRESHOLD = 0.35;
export const CAT_MIN_ITEMS = 8;
export const CAT_MAX_ITEMS = 40;

export type StoppingStatus =
  | "continue"
  | "stopped_se"
  | "stopped_max_items"
  | "stopped_min_met_bank_exhausted"
  | "bank_exhausted_below_min";

export type StoppingInput = {
  itemsAdministered: number;
  standardError: number;
  remainingItems: number;
  seThreshold?: number;
  minItems?: number;
  maxItems?: number;
};

export function evaluateStoppingRule(input: StoppingInput): StoppingStatus {
  const seThreshold = input.seThreshold ?? CAT_SE_THRESHOLD;
  const minItems = input.minItems ?? CAT_MIN_ITEMS;
  const maxItems = input.maxItems ?? CAT_MAX_ITEMS;
  const n = input.itemsAdministered;
  const remaining = input.remainingItems;

  if (remaining <= 0) {
    if (n >= minItems) return "stopped_min_met_bank_exhausted";
    return "bank_exhausted_below_min";
  }

  if (n >= maxItems) return "stopped_max_items";

  if (n >= minItems && input.standardError <= seThreshold) return "stopped_se";

  return "continue";
}

export function isTerminalStatus(status: StoppingStatus): boolean {
  return status !== "continue";
}
