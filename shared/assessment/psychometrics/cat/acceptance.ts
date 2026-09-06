/**
 * Engineering-default CAT acceptance thresholds.
 * NOT ratified — reviewer sign-off required before GATE_VERDICT=VERIFIED.
 */

export const ACCEPTANCE_NEEDS_REVIEWER_RATIFICATION = true as const;

export type AcceptanceThresholds = {
  /** Root-mean-square error of recovered θ vs true θ in simulation. */
  maxRmse: number;
  /** Absolute bias |mean(θ̂ − θ)|. */
  maxAbsBias: number;
  /** Mean items administered upper bound for efficiency claim. */
  maxMeanItems: number;
  /** Minimum correlation of shadow vs fixed-form θ. */
  minThetaCorrelation: number;
  /** Fraction of sims stopping with SE ≤ threshold. */
  minSeStopRate: number;
};

/** Defaults — engineering only; see docs/assessment/ACCEPTANCE_CRITERIA.md. */
export const ENGINEERING_DEFAULT_ACCEPTANCE: AcceptanceThresholds = {
  maxRmse: 0.5,
  maxAbsBias: 0.2,
  maxMeanItems: 30,
  minThetaCorrelation: 0.85,
  minSeStopRate: 0.8,
};

export type AcceptanceMetrics = {
  rmse: number;
  absBias: number;
  meanItems: number;
  thetaCorrelation: number;
  seStopRate: number;
  anyProvisional: boolean;
};

export type AcceptanceVerdict = {
  pass: boolean;
  shipAllowed: boolean;
  reasons: string[];
  thresholds: AcceptanceThresholds;
  needsReviewerRatification: true;
};

/**
 * Compare metrics to engineering defaults.
 * Ship is refused when any provisional item is present, regardless of metrics.
 */
export function evaluateAcceptance(
  metrics: AcceptanceMetrics,
  thresholds: AcceptanceThresholds = ENGINEERING_DEFAULT_ACCEPTANCE,
): AcceptanceVerdict {
  const reasons: string[] = [];
  if (metrics.anyProvisional) {
    reasons.push("provisional items present — refuse ship verdict");
  }
  if (metrics.rmse >= thresholds.maxRmse) {
    reasons.push(`RMSE ${metrics.rmse} >= ${thresholds.maxRmse}`);
  }
  if (metrics.absBias >= thresholds.maxAbsBias) {
    reasons.push(`|bias| ${metrics.absBias} >= ${thresholds.maxAbsBias}`);
  }
  if (metrics.meanItems > thresholds.maxMeanItems) {
    reasons.push(`mean items ${metrics.meanItems} > ${thresholds.maxMeanItems}`);
  }
  if (metrics.thetaCorrelation < thresholds.minThetaCorrelation) {
    reasons.push(
      `theta correlation ${metrics.thetaCorrelation} < ${thresholds.minThetaCorrelation}`,
    );
  }
  if (metrics.seStopRate < thresholds.minSeStopRate) {
    reasons.push(`SE stop rate ${metrics.seStopRate} < ${thresholds.minSeStopRate}`);
  }

  const pass = reasons.length === 0;
  return {
    pass,
    shipAllowed: pass && !metrics.anyProvisional,
    reasons,
    thresholds,
    needsReviewerRatification: true,
  };
}
