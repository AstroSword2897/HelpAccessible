import type { ComplexityLevel } from "./types";

export const RUBRIC_SCHEMA_VERSION = "1.0.0" as const;

export type RubricCriterionId = "C1" | "C2" | "C3" | "C4" | "C5" | "C6" | "C7" | "C8";

export const RUBRIC_CRITERION_IDS: RubricCriterionId[] = [
  "C1",
  "C2",
  "C3",
  "C4",
  "C5",
  "C6",
  "C7",
  "C8",
];

export const RUBRIC_CRITERIA: Record<RubricCriterionId, { name: string }> = {
  C1: { name: "Prompt dependency" },
  C2: { name: "Response latency" },
  C3: { name: "Error correction" },
  C4: { name: "Abstraction" },
  C5: { name: "Generalization" },
  C6: { name: "Retention" },
  C7: { name: "Initiation" },
  C8: { name: "Fluency" },
};

type RubricCell = { pass: string; fail: string };

const LEVELS: ComplexityLevel[] = [1, 2, 3, 4, 5];

/** Placeholder operational cells — replace with CCF redesign verbatim text without changing IDs. */
function buildPlaceholderCells(): Record<RubricCriterionId, Record<ComplexityLevel, RubricCell>> {
  const out = {} as Record<RubricCriterionId, Record<ComplexityLevel, RubricCell>>;
  for (const criterion of RUBRIC_CRITERION_IDS) {
    const name = RUBRIC_CRITERIA[criterion].name;
    out[criterion] = {} as Record<ComplexityLevel, RubricCell>;
    for (const level of LEVELS) {
      out[criterion][level] = {
        pass: `L${level} ${name}: meets criterion (placeholder — paste CCF redesign text).`,
        fail: `L${level} ${name}: does not meet criterion (placeholder — paste CCF redesign text).`,
      };
    }
  }
  return out;
}

export const RUBRIC_CELLS = buildPlaceholderCells();

export function rubricCell(
  criterion: RubricCriterionId,
  level: ComplexityLevel,
): RubricCell {
  return RUBRIC_CELLS[criterion][level];
}
