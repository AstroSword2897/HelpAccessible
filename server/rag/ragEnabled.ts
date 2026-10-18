/**
 * Whether recommendations carry RAG source evidence (ADR-015; plan Part 5). Read through the feature registry
 * like every release-controlled flag: off in production unless RAG_EVIDENCE is explicitly on, and the V1.0
 * manifest turns it on only after the §7.7 evaluation passes (A-15). With it off, recommendations are
 * byte-identical to today's.
 */
import { isFeatureEnabled } from "@shared/featureRegistry";

export function isRagEvidenceEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return isFeatureEnabled("ragEvidence", env, "server");
}
