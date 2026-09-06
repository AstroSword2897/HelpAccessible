/**
 * Concurrent validity: Pearson correlation of paired scores from arrays.
 * External CSV only — no benchmark instrument data lives in this repo.
 */

export function concurrentValidityCorrelation(
  scoresA: readonly number[],
  scoresB: readonly number[],
): number | null {
  if (scoresA.length !== scoresB.length || scoresA.length < 2) return null;
  const n = scoresA.length;
  const mx = scoresA.reduce((a, b) => a + b, 0) / n;
  const my = scoresB.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < n; i++) {
    const a = scoresA[i]! - mx;
    const b = scoresB[i]! - my;
    num += a * b;
    dx += a * a;
    dy += b * b;
  }
  if (dx <= 0 || dy <= 0) return null;
  return num / Math.sqrt(dx * dy);
}

export type ConcurrentValidityReport = {
  n: number;
  correlation: number | null;
  status: "MEASURED" | "NOT_MEASURED";
  note: string;
};

export function summarizeConcurrentValidity(
  scoresA: readonly number[],
  scoresB: readonly number[],
): ConcurrentValidityReport {
  const note =
    "External paired scores only; no concurrent benchmark CSV is shipped in-repo.";
  if (scoresA.length === 0 || scoresB.length === 0 || scoresA.length !== scoresB.length) {
    return { n: 0, correlation: null, status: "NOT_MEASURED", note };
  }
  const correlation = concurrentValidityCorrelation(scoresA, scoresB);
  return {
    n: scoresA.length,
    correlation,
    status: correlation == null ? "NOT_MEASURED" : "MEASURED",
    note,
  };
}
