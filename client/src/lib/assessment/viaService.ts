export function isAssessmentViaService(): boolean {
  const raw = import.meta.env.VITE_ASSESSMENT_VIA_SERVICE;
  return raw === "1" || raw === "true";
}
