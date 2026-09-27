/** Classifies lap_star_ledger read failures for route-level responses. */

export type LapStarFailureKind = "ledger_missing" | "db_not_configured" | "query_failed";

export class LapStarBalanceError extends Error {
  readonly kind: LapStarFailureKind;
  readonly pgCode?: string;

  constructor(kind: LapStarFailureKind, message: string, pgCode?: string) {
    super(message);
    this.name = "LapStarBalanceError";
    this.kind = kind;
    this.pgCode = pgCode;
  }
}

function pgCodeOf(err: unknown): string | undefined {
  if (err && typeof err === "object" && "code" in err) {
    return String((err as { code?: unknown }).code);
  }
  return undefined;
}

export function classifyLapStarQueryError(err: unknown): LapStarBalanceError {
  if (err instanceof LapStarBalanceError) return err;
  const msg = err instanceof Error ? err.message : String(err);
  const pgCode = pgCodeOf(err);
  if (pgCode === "42P01" || /relation ["']?lap_star_ledger["']? does not exist/i.test(msg)) {
    return new LapStarBalanceError(
      "ledger_missing",
      "lap_star_ledger relation is missing (apply migrations/062_lap_star_ledger.sql)",
      pgCode,
    );
  }
  if (/Database is not configured/i.test(msg)) {
    return new LapStarBalanceError("db_not_configured", msg, pgCode);
  }
  return new LapStarBalanceError("query_failed", msg.slice(0, 200), pgCode);
}
