# Service contracts

Wire contracts are **JSON Schema snapshots generated from Zod**. They are a **CI floor**, not a full substitute for runtime Zod validation. Versioning policy: [GOVERNANCE.md](./GOVERNANCE.md) §G3.

## Layout

| Path | Source |
|------|--------|
| `contracts/events/auxelEvent.schema.json` | `shared/events/schemas.ts` → `auxelEventSchema` |
| `contracts/events/auxelEventTypes.json` | `AUXEL_EVENT_TYPES` |
| `contracts/http/behaviorRecommendations.schema.json` | `behaviorRecommendationsSchema` |
| `contracts/http/outcomeResponse.schema.json` | `outcomeResponseSchema` |
| `contracts/http/auth/sessionClaims.schema.json` | `shared/auth-service/schemas.ts` → `sessionClaimsSchema` |
| `contracts/http/auth/error.schema.json` | `shared/auth-service/schemas.ts` → `authErrorSchema` |
| `contracts/http/play-comm/*.schema.json` | `shared/learn-and-play/play-comm/apiContracts.ts` |

## Commands

```bash
npm run contracts:generate   # write JSON under contracts/
npm run contracts:check      # drift test (Vitest) — fails if committed JSON ≠ regenerate
```

Do not hand-edit generated JSON. Change Zod, regenerate, commit both.

## Zod refine / superRefine caveat

`zod-to-json-schema` **drops** arbitrary predicates. Known refine-bearing schemas in this repo include:

| Module | Note |
|--------|------|
| [`shared/passwordPolicy.ts`](../shared/passwordPolicy.ts) | Character-class count `.refine` |
| [`shared/behavior/phase4Schemas.ts`](../shared/behavior/phase4Schemas.ts) | Invite body refinements |

**Rule:** Producers and in-process consumers must keep validating with **Zod**. Cross-language or CI structural checks may use JSON Schema only as a compatibility floor. A payload that passes JSON Schema can still fail Zod.

## Consumer / provider duties

**Provider (monolith today):**

1. Own Zod schemas in `shared/`  
2. Regenerate contracts in the same PR  
3. Additive-only changes on existing `*.vN` event types  

**Future consumer service:**

1. Pin / vend the JSON Schema (or import from this repo)  
2. Still apply domain validation equivalent to Zod where refinements matter  
3. Fail CI if contracts drift against the version you claim to support  

## Breaking changes

Introduce `*.v(N+1)`, dual-publish/read per RFC, then retire `vN`. Never silently mutate `v1` field meaning.
