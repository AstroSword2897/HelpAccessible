/** Upper bound for a plausible child age, matching the skill_assessments.age_months CHECK (migration 089). */
export const MAX_CHILD_AGE_MONTHS = 300;

/**
 * Whole months between a date of birth and `now` (UTC calendar dates), or null when the date is missing, invalid,
 * in the future, or older than MAX_CHILD_AGE_MONTHS. The skill check uses it to skip questions above the child's age.
 */
export function ageInMonths(dateOfBirth: string | Date | null | undefined, now: Date): number | null {
  if (dateOfBirth == null) return null;
  const birth = dateOfBirth instanceof Date ? dateOfBirth : new Date(dateOfBirth);
  if (Number.isNaN(birth.getTime())) return null;
  let months =
    (now.getUTCFullYear() - birth.getUTCFullYear()) * 12 + (now.getUTCMonth() - birth.getUTCMonth());
  if (now.getUTCDate() < birth.getUTCDate()) months -= 1;
  if (months < 0 || months > MAX_CHILD_AGE_MONTHS) return null;
  return months;
}
