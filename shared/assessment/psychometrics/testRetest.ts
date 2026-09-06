/**
 * Test–retest reliability via Pearson correlation of paired scores.
 */

/** Pearson r for paired time-1 / time-2 scores. null if undefined. */
export function testRetestCorrelation(
  time1: readonly number[],
  time2: readonly number[],
): number | null {
  if (time1.length !== time2.length || time1.length < 2) return null;
  const n = time1.length;
  const mx = time1.reduce((a, b) => a + b, 0) / n;
  const my = time2.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < n; i++) {
    const a = time1[i]! - mx;
    const b = time2[i]! - my;
    num += a * b;
    dx += a * a;
    dy += b * b;
  }
  if (dx <= 0 || dy <= 0) return null;
  return num / Math.sqrt(dx * dy);
}

export type TestRetestReport = {
  n: number;
  correlation: number | null;
  status: "MEASURED" | "NOT_MEASURED";
};

export function summarizeTestRetest(
  time1: readonly number[],
  time2: readonly number[],
): TestRetestReport {
  if (time1.length === 0 || time2.length === 0 || time1.length !== time2.length) {
    return { n: 0, correlation: null, status: "NOT_MEASURED" };
  }
  const correlation = testRetestCorrelation(time1, time2);
  return {
    n: time1.length,
    correlation,
    status: correlation == null ? "NOT_MEASURED" : "MEASURED",
  };
}
