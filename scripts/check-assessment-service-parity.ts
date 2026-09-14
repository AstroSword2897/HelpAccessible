#!/usr/bin/env npx tsx
/**
 * Offline parity smoke for assessment-service flag OFF path.
 * Staging dual-run with ASSESSMENT_VIA_SERVICE=1 is OPS_GATED (P3b).
 */
import { isAssessmentViaService, getAssessmentServiceUrl } from "../server/assessmentServiceClient";

function main(): void {
  const via = isAssessmentViaService();
  const url = getAssessmentServiceUrl();
  if (via && !url) {
    console.error("parity FAIL: ASSESSMENT_VIA_SERVICE on without ASSESSMENT_SERVICE_URL");
    process.exit(1);
  }
  console.log(
    JSON.stringify({
      ok: true,
      assessmentViaService: via,
      assessmentServiceUrlConfigured: Boolean(url),
      note: via
        ? "Flag ON — run staging soak (P3b); this script does not fabricate soak evidence"
        : "Flag OFF — monolith assessment routes authoritative",
    }),
  );
}

main();
