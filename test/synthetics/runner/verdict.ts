export type SyntheticVerdict = "PASS" | "FAIL" | "ERROR" | "TIMEOUT" | "BLOCKED" | "UNCERTAIN";

export type AssertionFailure = {
  layer: "ui" | "http" | "backend" | "console" | "performance" | "infra";
  expected: string;
  actual: string;
};

export function foldVerdict(args: {
  timeout: boolean;
  blockedReason?: string;
  infraError?: string;
  failures: AssertionFailure[];
}): SyntheticVerdict {
  if (args.infraError) return "ERROR";
  if (args.blockedReason) return "BLOCKED";
  if (args.timeout) return "TIMEOUT";
  if (args.failures.length > 0) return "FAIL";
  return "PASS";
}
