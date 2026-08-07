import type { RubricCriterionId } from "./rubric";
import type { ComplexityLevel } from "./types";

export function isMismatch(
  plannedLevel: ComplexityLevel,
  independentLevel: ComplexityLevel,
): boolean {
  return plannedLevel > independentLevel + 1;
}

export function mismatchDetail(
  planned: ComplexityLevel,
  independent: ComplexityLevel,
  criterionIds: RubricCriterionId[] = [],
): {
  isMismatch: boolean;
  planned: ComplexityLevel;
  independent: ComplexityLevel;
  criterionIds: RubricCriterionId[];
} {
  return {
    isMismatch: isMismatch(planned, independent),
    planned,
    independent,
    criterionIds,
  };
}

export class MismatchError extends Error {
  readonly plannedLevel: ComplexityLevel;
  readonly independentLevel: ComplexityLevel;

  constructor(plannedLevel: ComplexityLevel, independentLevel: ComplexityLevel) {
    super(
      `Planned level L${plannedLevel} exceeds independent L${independentLevel} + 1`,
    );
    this.name = "MismatchError";
    this.plannedLevel = plannedLevel;
    this.independentLevel = independentLevel;
  }
}
