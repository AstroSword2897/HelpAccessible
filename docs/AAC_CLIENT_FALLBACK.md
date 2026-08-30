# AAC client fallback (Child Tablet)

Hard rule: never blank the board. Deterministic local catalog is always available.

| Condition | Behavior |
|-----------|----------|
| aac-service unreachable | Use static catalog from `shared/communicationBoards`. Optional last-known `catalogVersion` in memory. |
| aac-service timeout | Same static catalog. Queue taps in `use-tablet-events` offline buffer. |
| Inference circuit-open / low confidence | aac-service returns `rankingApplied: false` + deterministic tiles. Client renders `tilesRanked`. |
| Stale board (>24h) | Background refetch; keep last-known board until refresh succeeds. |

See [ADR 005](./adr/005-aac-inference-confidence.md) and [ADR 008](./adr/008-aac-schema-dual-write.md).
