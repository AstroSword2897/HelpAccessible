import { SafetyPolicyViolation } from "../errors";

export type ExplicitContextSelection =
  | "explicit_child_selection"
  | "explicit_partner_selection";

/**
 * Hard rule: FunctionalSupportContext activation is never automatic.
 * Device inactivity, speech latency, message rejection, ABC patterns, and
 * behavior_events must not be used as triggers — callers pass only an explicit
 * selection token from child or authorized partner UI.
 */
export function assertExplicitContextSelection(
  input: unknown,
): asserts input is ExplicitContextSelection {
  if (input !== "explicit_child_selection" && input !== "explicit_partner_selection") {
    throw new SafetyPolicyViolation(
      "FunctionalSupportContext must be explicitly selected by child or authorized partner. " +
        "Device inactivity, speech latency, and message rejection are not valid triggers.",
    );
  }
}

export function selectFunctionalSupportContext(input: unknown): ExplicitContextSelection {
  assertExplicitContextSelection(input);
  return input;
}
