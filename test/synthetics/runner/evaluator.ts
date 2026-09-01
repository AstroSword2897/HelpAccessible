export type EvaluatorVerdict = "PASS" | "FAIL" | "PARTIAL" | "UNTESTABLE";

export type EvaluatorInput = {
  testId: string;
  failures: Array<{ layer: string; expected: string; actual: string }>;
  infraError?: string;
  blockedReason?: string;
};

/** Phase 7: independent evaluator — does not re-run browser actions. */
export function evaluateMission(input: EvaluatorInput): EvaluatorVerdict {
  if (input.infraError || input.blockedReason) return "UNTESTABLE";
  if (input.failures.length === 0) return "PASS";
  return "FAIL";
}
