export class DuplicateApplyIdempotencyError extends Error {
  readonly code = "duplicate_apply_idempotency";
  constructor(public readonly idempotencyKey: string) {
    super("Duplicate idempotency key");
    this.name = "DuplicateApplyIdempotencyError";
  }
}
