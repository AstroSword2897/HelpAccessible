/** Thrown when a play-comm safety policy is violated (context selection, allowlist, etc.). */
export class SafetyPolicyViolation extends Error {
  readonly code = "SAFETY_POLICY_VIOLATION" as const;

  constructor(message: string) {
    super(message);
    this.name = "SafetyPolicyViolation";
  }
}
