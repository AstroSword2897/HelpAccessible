# RC-2: the V1 evidence ledger carries no residual-risk section

Owner, 2026-12-24: "get rid of the residual risk section as per the release/v1-evidence-ledger.json file".

## Intended behaviour
- Rows in `release/v1-evidence-ledger.json` have no `residualRisk` field.
- The generated `docs/release/v1-evidence-ledger.md` has no "Residual risk" column.
- What a row still needs is shown by its evidence, its best passing level against the required level, its exception
  (if any) and its plan items. Nothing else changes: levels, non-waivable rows, evidence validation, exceptions and
  the board stay as they are.

## Responsibilities
- `scripts/release-control.ts`: the `LedgerRow` type and `renderLedger` drop the field and the column.
- `scripts/release-control.test.ts`: asserts the rendered ledger has no residual-risk column and the committed ledger
  has no `residualRisk` field.
- `docs/backlog/RC-1-evidence-ledger-and-board.md`: the row description no longer lists residual risk.

## Checks
- `npm run render:release-control` regenerates the ledger page; CI's `git diff --exit-code` on it stays clean.
- `scripts/release-control.test.ts` and `scripts/v1-registry.test.ts` pass.
