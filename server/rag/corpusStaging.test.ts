/** @vitest-environment node */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { evidenceClaimInputSchema, evidenceIds, splitPassages } from "./ingest";
import { ragSourceInputSchema } from "./sources";

const corpusRoot = join(process.cwd(), "docs/rag/corpus");
const json = (name: string) => JSON.parse(readFileSync(join(corpusRoot, name), "utf8"));
const markdown = (name: string) => readFileSync(join(corpusRoot, name), "utf8");

describe("staged BLM evidence corpus", () => {
  it.each([
    "positive-partnerships-visual-supports.source.json",
    "fct-meta-analysis-2025.source.json",
  ])("has a valid, licensed source manifest: %s", (name) => {
    const source = ragSourceInputSchema.parse(json(name));
    expect(source.permissionStatus).toBe("granted");
    expect(source.permissionRef).toContain("creativecommons.org/licenses/by/4.0");
  });

  it.each([
    "visual-support-single-event.claim.json",
    "fct-single-event.claim.json",
  ])("has a valid claim that remains reviewable: %s", (name) => {
    const claim = evidenceClaimInputSchema.parse(json(name));
    // Intervention-general until the single-event pattern lands (PR #278 split: PR 4 restores the pattern link).
    expect(claim.patternId).toBeNull();
    expect(claim.limitations).toBeTruthy();
    expect(claim.safetyConsiderations.length).toBeGreaterThan(0);
  });

  it("produces the stable evidence IDs documented for later review", () => {
    const visualIds = evidenceIds(
      "positive-partnerships-visual-supports",
      splitPassages(markdown("positive-partnerships-visual-supports.md")),
    );
    const fctIds = evidenceIds(
      "fct-meta-analysis-2025",
      splitPassages(markdown("fct-meta-analysis-2025.md")),
    );

    expect(visualIds).toContain(
      "positive-partnerships-visual-supports:selecting-a-visual-support:1",
    );
    expect(fctIds).toContain(
      "fct-meta-analysis-2025:limitations-and-implementation-context:1",
    );
  });
});
