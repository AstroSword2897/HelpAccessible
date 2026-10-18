/** Monday (UTC) of the ISO week containing `date`, as YYYY-MM-DD: the week a caregiver mark counts in. */
export function isoWeekStartOf(date: Date): string {
  const day = (date.getUTCDay() + 6) % 7;
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() - day)).toISOString().slice(0, 10);
}
