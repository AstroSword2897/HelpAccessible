export type IndexStatus = "ok" | "insufficient_data";

export interface IndexResult {
  value: number | null;
  status: IndexStatus;
  reason?: string;
  unit: "0-100" | "ratio" | "ordinal";
}

export interface ScoringConfig {
  configVersion: string;
  dcsLowThreshold: number;
  mdc: number;
  helpStepLatencyMs: number;
}

export const DEFAULT_SCORING_CONFIG: ScoringConfig = {
  configVersion: "1.0.0",
  dcsLowThreshold: 60,
  mdc: 5,
  helpStepLatencyMs: 8000,
};
