# ADR 006: Play-comm compose tile-picker removal (keep AAC shadow)

**Status:** Accepted  
**Date:** 2026-08-29  
**Deciders:** Product / Architecture  

## Context

Playtime compose currently offers two overlapping symbol surfaces:

1. **Compose tile-picker** — Compose toggle → `CommunicationComposer` → `ContinueDraftChip` (“Continue your message?”) → Core 40 drawer / symbol chips (`Core40Drawer`, `core40Slot`, `showCore40`, `appendSymbol`).
2. **AAC shadow** — six ranked symbols via `rankAacShadowSlots` + `AacShadowRow` (client) and `server/play-comm/shadowRank.ts` (server twin). Deterministic recency + core priority. Golden tests exist.

Product intent: remove the compose tile-picker UX. Keep shadow ranking. Communication **boards** (Child Tablet packs) are a separate surface owned by aac-service.

## Decision

### Remove (Phase 6 / PR #7)

- `Core40Drawer` and its tests
- Compose toggle in `MyWorldPanel` (“Compose” / “Hide message”)
- `CommunicationComposer` symbol-draft path and `ContinueDraftChip`
- `core40Slot`, `showCore40`, drawer `appendSymbol` flow
- `onMoreWords` full-vocabulary compose path (unless speech-only)

### Keep

- `rankAacShadowSlots`, `AAC_SHADOW_MAX_SLOTS` (6)
- `useAacShadow`, `AacShadowRow`
- Server twin `shadowRank.ts` and golden tests
- Fast Support, Quiet Mode, speech / help-me-say-more
- After drawer deletion, rename `shared/learn-and-play/play-comm/core40/` → `aac-shadow/` (catalog + ranking only)

### Future shadow inference (Phase 8 optional)

Same ranking shape as today — do not invent a second contract:

```
POST /v1/predict/symbols
Input:  { childId, contextTagIds[], candidateSymbolIds[], recency[]?, modelVersion? }
Output: { rankedSymbolIds[], confidence, modelVersion, fallbackReason? }
```

Client and server slice to `AAC_SHADOW_MAX_SLOTS`. On low confidence or circuit-open, use `rankAacShadowSlots`. Confidence formula is [ADR 005](./005-aac-inference-confidence.md).

## Verification checklist (PR #7)

Zero remaining references to `Core40Drawer`, `ContinueDraftChip`, `core40Slot`, `showCore40`. Golden tests for `rankAacShadowSlots` stay green.

## Consequences

- Children tap board tiles (Child Tablet) and shadow slots (Playtime speech), not a 40-symbol compose drawer.
- Shadow can later call inference without changing slot count or fallback semantics.

## References

- [005-aac-inference-confidence.md](./005-aac-inference-confidence.md)
- [`shared/learn-and-play/play-comm/aac-shadow/ranking.ts`](../../shared/learn-and-play/play-comm/aac-shadow/ranking.ts)
